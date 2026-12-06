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
  type Status,
} from "./store";
import { RECIPIENT_USAGE_TERMS } from "./terms";
import { escapeHtml as e, formatRub, plural } from "./text";

/**
 * Тексты сообщений: подпись под картинкой (её Лина пересылает клиенту) и
 * служебная карточка сертификата (её видят только Лина и администратор).
 * Разметка — HTML для Telegram (parse_mode: "HTML"): жирный, курсив,
 * цитата, моноширинный номер (копируется нажатием) и условия под катом.
 * Эмодзи в Telegram и так рисуются в стиле Apple.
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

/** Подпись к файлу без сжатия и подсказка после готового сертификата (HTML). */
export const PACKAGE_DOC_CAPTION =
  "🖨 Та же открытка файлом — без сжатия и полей, для печати.";
export const PACKAGE_HINT = [
  "☝️ <b>Готово!</b> Перешлите клиенту сообщение с открыткой — подпись уйдёт вместе с ней.",
  "",
  "<i>Чтобы не было видно, что оно от бота: «Переслать» → «Скрыть имя отправителя».</i>",
].join("\n");

/** Telegram обрезает подпись к фото длиннее 1024 знаков — следит тест. */
export const CAPTION_LIMIT = 1024;

/**
 * Подпись под открыткой — для получателя: Лина пересылает её как есть.
 * Имена — ровно как их ввели («Для Анны», «от Максима»), без своих
 * предлогов. Если сумму решили не показывать, её нет и здесь.
 */
export function clientCaption(c: Certificate): string {
  const out = [
    "🎁 <b>Подарочный сертификат</b>",
    "<i>на услуги стилиста Лины Холод</i>",
  ];
  if (c.recipient || c.wish || c.sender) {
    out.push("");
    if (c.recipient) out.push(`💌 <b>${e(c.recipient)}</b>`);
    if (c.wish) out.push(`<blockquote><i>${e(c.wish)}</i></blockquote>`);
    if (c.sender) out.push(`<i>${e(c.sender)}</i>`);
  }
  out.push("");
  if (c.showAmount) out.push(`💳 Номинал: <b>${rub(c.nominal)}</b>`);
  out.push(`🔖 Номер: <code>${c.code}</code>`);
  out.push(`⏳ Действует до <b>${formatDateLong(c.expiresOn)}</b>`);
  out.push(
    "",
    "✨ <b>Как воспользоваться</b>",
    "Напишите Лине и назовите номер сертификата — вместе подберёте услугу и удобное время.",
    "",
    `💬 <a href="${e(contactMessageUrl(c.code))}">Написать Лине</a>`,
    `🔗 <a href="${e(pageUrl(c.token))}">Страница сертификата</a>`,
    "",
    `<blockquote expandable>📋 <b>Условия</b>\n${RECIPIENT_USAGE_TERMS.map((t) => `• ${t}`).join("\n")}</blockquote>`,
  );
  return out.join("\n");
}

/** Видимая длина HTML-подписи — так её считает Telegram (для теста лимита). */
export function visibleLength(html: string): number {
  return html
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&").length;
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

const STATUS_ICON: Record<Status, string> = {
  active: "🟢",
  partial: "🟡",
  used: "⚪️",
  expired: "⌛️",
  cancelled: "⛔️",
};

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
    `🎟 <code>${c.code}</code> · ${STATUS_ICON[c.status]} <b>${STATUS_LABEL[c.status]}</b>`,
    "",
    c.balance === c.nominal
      ? `💰 Остаток: <b>${rub(c.balance)}</b> — весь номинал`
      : `💰 Остаток: <b>${rub(c.balance)}</b> из ${rub(c.nominal)}`,
  ];
  if (!c.showAmount) lines.push("🙈 Сумма на открытке не показана");
  lines.push(
    `⏳ Действует до ${formatDateShort(c.expiresOn)}` +
      (isUsable(c.status)
        ? left === 0
          ? " — <b>последний день</b>"
          : ` — ещё ${left} ${plural(left, "день", "дня", "дней")}`
        : ""),
  );
  lines.push("");
  lines.push(`🎨 Дизайн: ${design.name}`);
  lines.push(`💌 Кому: ${c.recipient ? e(c.recipient) : "—"}`);
  lines.push(`✍️ От кого: ${c.sender ? e(c.sender) : "—"}`);
  lines.push(`💬 Пожелание: ${c.wish ? `<i>«${e(c.wish)}»</i>` : "—"}`);
  lines.push(`👤 Покупатель: ${c.buyer ? e(c.buyer) : "—"}`);
  lines.push(`🗓 Выпущен: ${formatMoment(c.issuedAt)}`);
  if (c.deliverAt)
    lines.push(
      `📨 Доставка: ${formatMoment(c.deliverAt)} — ${c.deliveredAt ? "отправлено" : "ждёт"}`,
    );
  if (c.cancelledAt && c.cancelReason)
    lines.push(`⛔️ Причина аннулирования: ${e(c.cancelReason)}`);
  lines.push(`🔗 <a href="${e(pageUrl(c.token))}">Страница получателя</a>`);
  if (ops.length) {
    // Последние 15 операций: длинная история не влезет в сообщение.
    const shown = ops.slice(-15);
    const history = shown.map(historyLine);
    if (ops.length > shown.length)
      history.unshift(`… ещё ${ops.length - shown.length} раньше`);
    lines.push(
      "",
      `<blockquote expandable>📜 <b>История</b>\n${history.join("\n")}</blockquote>`,
    );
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
