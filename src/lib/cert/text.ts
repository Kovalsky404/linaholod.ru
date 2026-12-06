/**
 * Суммы, коды и тексты сертификата: общие для сайта, бота и мини-приложения.
 * Без зависимостей от Next и картинок — модуль грузится и в обычном Node.
 */

/** Готовые номиналы — по ценам услуг: от консультации до работы с гардеробом. */
export const CERTIFICATE_AMOUNTS = [5000, 10000, 15000, 25000, 35000] as const;
export const DEFAULT_AMOUNT = 10000;

/** Границы своей суммы. Те же числа — во втором пункте условий. */
export const MIN_AMOUNT = 500;
export const MAX_AMOUNT = 500000;

/** Пожелание на картинке: не длиннее 15 слов и 140 знаков — иначе мелко. */
export const WISH_MAX_WORDS = 15;
export const WISH_MAX_CHARS = 140;
/** «Для Анны», «от Максима»: одна строка на картинке. */
export const NAME_MAX_CHARS = 40;
/** Покупатель — имя и контакт для учёта. */
export const BUYER_MAX_CHARS = 200;
/** Комментарий к списанию. */
export const NOTE_MAX_CHARS = 200;

/**
 * «10 000». Разделитель — неразрывный пробел, собранный вручную, а не
 * Intl.NumberFormat: ICU в Node и в браузере ставят разные пробелы (U+00A0 /
 * U+202F), и серверная разметка разошлась бы с клиентской при гидратации.
 */
export function formatRub(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

export function isValidAmount(value: number | null): value is number {
  return (
    value !== null &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= MIN_AMOUNT &&
    value <= MAX_AMOUNT
  );
}

/**
 * Сумма, как её пишут в чате: «15000», «15 000», «15 000 ₽», «15к», «15 тыс».
 * Только целые рубли. null — если не число.
 */
export function parseAmount(input: string): number | null {
  const text = input
    .trim()
    .toLowerCase()
    .replace(/[\s  ]/g, "");
  const m = text.match(
    /^(\d+(?:[.,]\d+)?)(к|k|тыс\.?|т)?(₽|р\.?|руб\.?|rub)?$/,
  );
  if (!m) return null;
  const base = Number((m[1] as string).replace(",", "."));
  const value = m[2] ? base * 1000 : base;
  return Number.isFinite(value) && Number.isInteger(value) ? value : null;
}

// ── Код сертификата ─────────────────────────────────────────────────────

/** Без 0/O и 1/I: код диктуют голосом и переписывают с картинки. */
export const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const CODE_PREFIX = "LH-";
export const CODE_LENGTH = 5;

/** Кириллица, похожая на латиницу: Лина может набрать код русской раскладкой. */
const LOOKALIKES: Record<string, string> = {
  А: "A",
  В: "B",
  Е: "E",
  К: "K",
  М: "M",
  Н: "H",
  Р: "P",
  С: "C",
  Т: "T",
  Х: "X",
  У: "Y",
  З: "3",
  Ч: "4",
};

/**
 * «lh-k7m2q», «LH K7M2Q», «к7м2q» → «LH-K7M2Q». null — если это не код.
 * Префикс необязателен: искать удобно и по пяти знакам.
 */
export function normalizeCode(input: string): string | null {
  const upper = input
    .toUpperCase()
    .split("")
    .map((ch) => LOOKALIKES[ch] ?? ch)
    .join("")
    .replace(/[\s\-–—_.№#]/g, "");
  const body =
    upper.startsWith("LH") && upper.length === CODE_LENGTH + 2
      ? upper.slice(2)
      : upper;
  if (body.length !== CODE_LENGTH) return null;
  for (const ch of body) if (!CODE_ALPHABET.includes(ch)) return null;
  return CODE_PREFIX + body;
}

// ── Тексты на картинке ──────────────────────────────────────────────────

/**
 * Чистит текст для открытки. Эмодзи остаются — на картинке они рисуются
 * набором Apple (render.ts). Переводы строк и табуляции — в пробел,
 * невидимые служебные знаки убираем, кроме тех, из которых собраны сами
 * эмодзи: склейки (ZWJ, «👨‍👩‍👧») и тегов (флаги вроде 🏴󠁧󠁢󠁳󠁣󠁴󠁿).
 */
export function cleanText(input: string): string {
  return input
    .replace(/\p{Cc}/gu, " ")
    .replace(/(?![‍\u{E0020}-\u{E007F}])\p{Cf}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

export type TextCheck =
  | { ok: true; value: string }
  | { ok: false; error: string };

export function checkName(input: string): TextCheck {
  const value = cleanText(input);
  if (!value) return { ok: false, error: "Пустая строка — напишите текст." };
  if (value.length > NAME_MAX_CHARS)
    return {
      ok: false,
      error: `Длинно: ${value.length} знаков из ${NAME_MAX_CHARS}. Сократите — строка должна влезть на картинку.`,
    };
  return { ok: true, value };
}

export function checkWish(input: string): TextCheck {
  const value = cleanText(input);
  if (!value) return { ok: false, error: "Пустое пожелание — напишите текст." };
  const words = countWords(value);
  if (words > WISH_MAX_WORDS)
    return {
      ok: false,
      error: `Длинно: ${words} слов, можно до ${WISH_MAX_WORDS}. Сократите и пришлите ещё раз.`,
    };
  if (value.length > WISH_MAX_CHARS)
    return {
      ok: false,
      error: `Длинно: ${value.length} знаков, можно до ${WISH_MAX_CHARS}. Сократите и пришлите ещё раз.`,
    };
  return { ok: true, value };
}

export function checkFreeText(input: string, max: number): TextCheck {
  const value = input.replace(/\s+/g, " ").trim();
  if (!value) return { ok: false, error: "Пустая строка — напишите текст." };
  if (value.length > max)
    return { ok: false, error: `Длинно: ${value.length} знаков из ${max}.` };
  return { ok: true, value };
}

/** Экранирование для parse_mode HTML в Telegram. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** «1 сертификат», «3 сертификата», «5 сертификатов». */
export function plural(n: number, one: string, few: string, many: string) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}
