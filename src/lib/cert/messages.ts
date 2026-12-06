import { contactMessageUrl, pageUrl, CONTACT_URL } from "./config";
import {
  daysBetween,
  formatDateLong,
  formatDateShort,
  formatDayMonth,
  formatMoment,
  mskDate,
} from "./dates";
import { designOrDefault } from "./designs";
import type { CertificateArt } from "./render";
import {
  STATUS_LABEL,
  isUsable,
  type Certificate,
  type Operation,
} from "./store";
import { escapeHtml as e, formatRub, plural } from "./text";

/**
 * Тексты сообщений: подпись под картинкой (её Лина пересылает клиенту) и
 * служебная карточка сертификата (её видят только Лина и администратор).
 * Разметка — HTML для Telegram (parse_mode: "HTML").
 */

export function artFor(c: Certificate, preview = false): CertificateArt {
  return {
    design: c.design,
    amount: c.showAmount ? c.nominal : null,
    recipient: c.recipient,
    sender: c.sender,
    wish: c.wish,
    code: preview ? null : c.code,
    expiresOn: c.expiresOn,
    preview,
  };
}

const rub = (n: number) => `${formatRub(n)} ₽`;

/** Подпись к файлу без сжатия и подсказка после готового сертификата. */
export const PACKAGE_DOC_CAPTION =
  "Тот же сертификат файлом, без сжатия — для печати.";
export const PACKAGE_HINT =
  "☝️ Перешлите клиенту сообщение с картинкой. При пересылке можно скрыть, что оно от бота: «Переслать» → «Скрыть имя отправителя».";

/**
 * Подпись под картинкой — для получателя. Если сумму решили не показывать,
 * её нет и здесь: сообщение уходит получателю как есть.
 */
export function clientCaption(c: Certificate): string {
  const lines = ["<b>Подарочный сертификат lina H.</b>", ""];
  const to = [c.recipient, c.sender].filter(Boolean).join(" · ");
  if (to) lines.push(e(to), "");
  if (c.showAmount) lines.push(`Номинал — ${rub(c.nominal)}`);
  lines.push(`Номер — <b>${c.code}</b>`);
  lines.push(`Действует до ${formatDateLong(c.expiresOn)}`);
  lines.push("");
  lines.push(
    `Чтобы воспользоваться, <a href="${e(contactMessageUrl(c.code))}">напишите стилисту</a> и назовите номер сертификата.`,
  );
  lines.push(
    `<a href="${e(pageUrl(c.token))}">Страница сертификата</a> — ${c.showAmount ? "остаток, срок и условия" : "срок и условия"}.`,
  );
  return lines.join("\n");
}

const OP_LABEL: Record<Operation["kind"], string> = {
  issue: "выпуск",
  redeem: "списание",
  reversal: "отмена списания",
  extend: "продление",
  cancel: "аннулирован",
  restore: "возвращён",
  edit: "правка",
};

export function historyLine(op: Operation): string {
  const parts = [`${formatDayMonth(op.createdAt)} — ${OP_LABEL[op.kind]}`];
  if (op.kind === "redeem" || op.kind === "reversal" || op.kind === "issue")
    parts.push(
      ` ${op.kind === "redeem" ? "−" : op.kind === "reversal" ? "+" : ""}${rub(op.amount ?? 0)}`,
    );
  if (op.note) parts.push(` (${e(op.note)})`);
  if (op.kind === "redeem" && op.reversed) parts.push(" — отменено");
  return parts.join("");
}

/** Служебная карточка: всё о сертификате и история. */
export function cardText(
  c: Certificate,
  ops: Operation[],
  now = new Date(),
): string {
  const today = mskDate(now);
  const design = designOrDefault(c.design);
  const left = daysBetween(today, c.expiresOn);
  const lines = [
    `<b>${c.code}</b> · ${STATUS_LABEL[c.status]}`,
    "",
    `Номинал: ${rub(c.nominal)} · остаток: <b>${rub(c.balance)}</b>`,
  ];
  if (!c.showAmount) lines.push("Сумма на картинке: не показана");
  lines.push(
    `Действует до ${formatDateShort(c.expiresOn)}` +
      (isUsable(c.status)
        ? left === 0
          ? " (последний день)"
          : ` (ещё ${left} ${plural(left, "день", "дня", "дней")})`
        : ""),
  );
  lines.push(`Дизайн: ${design.name}`);
  lines.push(`Кому: ${c.recipient ? e(c.recipient) : "—"}`);
  lines.push(`От кого: ${c.sender ? e(c.sender) : "—"}`);
  lines.push(`Пожелание: ${c.wish ? `«${e(c.wish)}»` : "—"}`);
  lines.push(`Покупатель: ${c.buyer ? e(c.buyer) : "—"}`);
  lines.push(`Выпущен: ${formatMoment(c.issuedAt)}`);
  if (c.deliverAt)
    lines.push(
      `Доставка: ${formatMoment(c.deliverAt)} — ${c.deliveredAt ? "отправлено" : "ждёт"}`,
    );
  if (c.cancelledAt && c.cancelReason)
    lines.push(`Причина аннулирования: ${e(c.cancelReason)}`);
  lines.push(`<a href="${e(pageUrl(c.token))}">Страница получателя</a>`);
  if (ops.length) {
    lines.push("", "<b>История</b>");
    // Последние 15 операций: длинная история не влезет в сообщение.
    const shown = ops.slice(-15);
    if (ops.length > shown.length)
      lines.push(`… ещё ${ops.length - shown.length} раньше`);
    for (const op of shown) lines.push(historyLine(op));
  }
  return lines.join("\n");
}

/** Короткая строка для кнопки в списке (до ~60 знаков). */
export function listLabel(c: Certificate): string {
  const who = c.recipient ?? c.buyer ?? "без имени";
  const money =
    c.balance === c.nominal
      ? rub(c.nominal)
      : `${formatRub(c.balance)} из ${rub(c.nominal)}`;
  const mark =
    c.status === "cancelled"
      ? "✕ "
      : c.status === "used"
        ? "✓ "
        : c.status === "expired"
          ? "⌛ "
          : c.deliverAt && !c.deliveredAt
            ? "🕓 "
            : "";
  const short = who.length > 22 ? `${who.slice(0, 21)}…` : who;
  return `${mark}${c.code} · ${short} · ${money}`;
}

export { CONTACT_URL };
