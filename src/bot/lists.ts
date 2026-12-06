import { statSync } from "node:fs";
import { InlineKeyboard, InputFile, type Context } from "grammy";
import { adminAppUrl, pageUrl } from "@/lib/cert/config";
import { dbPath } from "@/lib/cert/store";
import {
  formatDateShort,
  formatMoment,
  formatMonth,
  isoToMskDate,
  mskDate,
} from "@/lib/cert/dates";
import { designOrDefault } from "@/lib/cert/designs";
import { listLabel } from "@/lib/cert/messages";
import {
  FILTER_LABEL,
  STATUS_LABEL,
  applyFilter,
  getMeta,
  listAll,
  operationsOf,
  search,
  stats,
  type ListFilter,
} from "@/lib/cert/store";
import { formatRub, plural } from "@/lib/cert/text";
import { showCard } from "./card";
import type { Deps } from "./wizard";

const rub = (n: number) => `${formatRub(n)} ₽`;
const PAGE = 8;
const FILTERS: ListFilter[] = [
  "active",
  "expiring",
  "scheduled",
  "used",
  "expired",
  "cancelled",
  "all",
];

/** Поиск по свободному тексту: код, имя, контакт. */
export async function runSearch(ctx: Context, deps: Deps, query: string) {
  const found = search(deps.db, query, deps.now());
  if (!found.length) {
    await ctx.reply(
      "Ничего не нашлось. Пришлите код (LH-…), имя получателя или покупателя, телефон.\nНовый сертификат — кнопка «Новый сертификат».",
    );
    return;
  }
  if (found.length === 1) return showCard(ctx, deps, found[0]!.id);
  const kb = new InlineKeyboard();
  for (const c of found.slice(0, 10))
    kb.text(listLabel(c), `c:${c.id}:o`).row();
  await ctx.reply(
    `Нашлось ${found.length} ${plural(found.length, "сертификат", "сертификата", "сертификатов")}${found.length > 10 ? ", показываю первые 10 — уточните запрос" : ""}:`,
    { reply_markup: kb },
  );
}

function filtersKeyboard(deps: Deps): InlineKeyboard {
  const all = listAll(deps.db, deps.now());
  const kb = new InlineKeyboard();
  FILTERS.forEach((f, i) => {
    if (i > 0 && i % 2 === 0) kb.row();
    kb.text(
      `${FILTER_LABEL[f]} · ${applyFilter(all, f, deps.now()).length}`,
      `l:${f}:0`,
    );
  });
  return kb.row().webApp("📊 Открыть таблицу", adminAppUrl());
}

export async function showFilters(ctx: Context, deps: Deps) {
  await ctx.reply("Какие сертификаты показать?", {
    reply_markup: filtersKeyboard(deps),
  });
}

/** «l:<фильтр>:<страница>» и «l:menu». */
export async function listCallback(ctx: Context, deps: Deps, data: string) {
  await ctx.answerCallbackQuery();
  const [, filterRaw, pageRaw] = data.split(":");
  if (filterRaw === "menu") {
    await ctx.editMessageText("Какие сертификаты показать?", {
      reply_markup: filtersKeyboard(deps),
    });
    return;
  }
  const filter = (FILTERS as string[]).includes(filterRaw ?? "")
    ? (filterRaw as ListFilter)
    : "active";
  const list = applyFilter(listAll(deps.db, deps.now()), filter, deps.now());
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const page = Math.min(Math.max(0, Number(pageRaw) || 0), pages - 1);
  const kb = new InlineKeyboard();
  for (const c of list.slice(page * PAGE, page * PAGE + PAGE))
    kb.text(listLabel(c), `c:${c.id}:o`).row();
  if (pages > 1) {
    if (page > 0) kb.text("‹ Назад", `l:${filter}:${page - 1}`);
    kb.text(`${page + 1} / ${pages}`, `l:${filter}:${page}`);
    if (page < pages - 1) kb.text("Дальше ›", `l:${filter}:${page + 1}`);
    kb.row();
  }
  kb.text("← Другие списки", "l:menu");
  const sum = list.reduce((s, c) => s + c.balance, 0);
  const text = list.length
    ? `<b>${FILTER_LABEL[filter]}</b> — ${list.length} ${plural(list.length, "сертификат", "сертификата", "сертификатов")}` +
      (filter === "active" || filter === "expiring"
        ? `, остаток ${rub(sum)}`
        : "")
    : `<b>${FILTER_LABEL[filter]}</b> — пока пусто.`;
  try {
    await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: kb });
  } catch {
    // «message is not modified» — нажали ту же страницу
  }
}

export async function showStats(ctx: Context, deps: Deps) {
  const s = stats(deps.db, deps.now());
  const lines = [
    `<b>Итоги на ${formatDateShort(mskDate(deps.now()))}</b>`,
    "",
    `Действуют: ${s.activeCount} — остаток ${rub(s.activeBalance)}`,
    `Истекают за 30 дней: ${s.expiringCount} — ${rub(s.expiringBalance)}`,
  ];
  if (s.scheduledCount) lines.push(`Ждут доставки: ${s.scheduledCount}`);
  lines.push(
    "",
    `За всё время: продано ${s.totalCount} на ${rub(s.totalSum)}, списано ${rub(s.totalRedeemed)}` +
      (s.burnedSum ? `, сгорело с истёкшими ${rub(s.burnedSum)}` : ""),
  );
  if (s.months.length) {
    lines.push("", "<b>По месяцам</b>");
    for (const m of s.months.slice(0, 6))
      lines.push(
        `${formatMonth(m.month)}: продано ${m.sold} на ${rub(m.soldSum)}, списано ${rub(m.redeemedSum)}`,
      );
  }
  await ctx.reply(lines.join("\n"), {
    parse_mode: "HTML",
    reply_markup: new InlineKeyboard().webApp(
      "📊 Открыть таблицу",
      adminAppUrl(),
    ),
  });
}

/** CSV для Excel: UTF-8 с BOM и «;» — так русский Excel открывает без вопросов. */
function csv(rows: (string | number | null)[][]): Buffer {
  const cell = (v: string | number | null) => {
    const s = v == null ? "" : String(v);
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return Buffer.from(
    "﻿" + rows.map((r) => r.map(cell).join(";")).join("\r\n"),
    "utf8",
  );
}

export async function sendExport(ctx: Context, deps: Deps) {
  const all = listAll(deps.db, deps.now());
  const certRows: (string | number | null)[][] = [
    [
      "Код",
      "Статус",
      "Номинал",
      "Остаток",
      "Сумма на картинке",
      "Дизайн",
      "Кому",
      "От кого",
      "Пожелание",
      "Покупатель",
      "Выпущен",
      "Действует до",
      "Доставка",
      "Ссылка",
    ],
  ];
  const opRows: (string | number | null)[][] = [
    ["Код", "Когда", "Операция", "Сумма", "Комментарий"],
  ];
  const opName: Record<string, string> = {
    issue: "Выпуск",
    redeem: "Списание",
    reversal: "Отмена списания",
    extend: "Продление",
    cancel: "Аннулирование",
    restore: "Возврат из аннулированных",
    edit: "Правка",
  };
  for (const c of all) {
    certRows.push([
      c.code,
      STATUS_LABEL[c.status],
      c.nominal,
      c.balance,
      c.showAmount ? "да" : "нет",
      designOrDefault(c.design).name,
      c.recipient,
      c.sender,
      c.wish,
      c.buyer,
      formatMoment(c.issuedAt),
      formatDateShort(c.expiresOn),
      c.deliverAt ? formatMoment(c.deliverAt) : null,
      pageUrl(c.token),
    ]);
    for (const op of operationsOf(deps.db, c.id))
      opRows.push([
        c.code,
        formatMoment(op.createdAt),
        opName[op.kind] ?? op.kind,
        op.kind === "redeem"
          ? -(op.amount ?? 0)
          : op.kind === "reversal" || op.kind === "issue"
            ? op.amount
            : null,
        op.note,
      ]);
  }
  const day = isoToMskDate(deps.now().toISOString());
  await ctx.replyWithDocument(
    new InputFile(csv(certRows), `сертификаты-${day}.csv`),
    {
      caption: `Сертификаты: ${all.length}. Открывается в Excel.`,
    },
  );
  await ctx.replyWithDocument(
    new InputFile(csv(opRows), `операции-${day}.csv`),
    {
      caption: "Все операции: выпуски, списания, продления.",
    },
  );
}

const startedAt = new Date();

/** /health — для администратора: жив ли бот, база, копии. */
export async function showHealth(ctx: Context, deps: Deps) {
  const all = listAll(deps.db, deps.now());
  let size = "—";
  try {
    size = `${(statSync(dbPath()).size / 1024).toFixed(0)} КБ`;
  } catch {
    // база в памяти (тесты)
  }
  const up = Math.round((Date.now() - startedAt.getTime()) / 60000);
  await ctx.reply(
    [
      "<b>Состояние</b>",
      `Версия: ${process.env.CERT_BUILD ?? "dev"}`,
      `Работает: ${up < 120 ? `${up} мин` : `${Math.round(up / 60)} ч`}`,
      `База: ${dbPath()} (${size}), сертификатов ${all.length}`,
      `Последняя копия базы: ${getMeta(deps.db, "backup_on") ?? "ещё не было"}`,
      `Последняя проверка доставок: ${getMeta(deps.db, "tick_at") ? formatMoment(getMeta(deps.db, "tick_at")!) : "—"}`,
    ].join("\n"),
    { parse_mode: "HTML" },
  );
}
