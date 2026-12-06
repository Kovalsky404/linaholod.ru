/**
 * Даты сертификатов. Всё считаем по Москве (UTC+3, без перехода на летнее
 * время): Лина и клиенты живут по московскому времени, а сервер — по UTC.
 *
 * Моменты (выпуск, списание, доставка) храним ISO-строкой в UTC.
 * Срок действия — календарная дата «YYYY-MM-DD» по Москве, включительно:
 * сертификат от 6 декабря 2026 действует по 6 июня 2027 включительно.
 */

const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Срок действия сертификата, месяцев. Тот же срок — в условиях на сайте. */
export const VALIDITY_MONTHS = 6;

const MONTHS_GEN = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];

const MONTHS_NOM = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
];

/** Московские «часы» момента: дата и время как поля UTC сдвинутого Date. */
function msk(date: Date): Date {
  return new Date(date.getTime() + MSK_OFFSET_MS);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Сегодняшняя дата по Москве, «YYYY-MM-DD». */
export function mskDate(now: Date = new Date()): string {
  const m = msk(now);
  return `${m.getUTCFullYear()}-${pad(m.getUTCMonth() + 1)}-${pad(m.getUTCDate())}`;
}

/** Час по Москве (0…23) — для ежедневных задач бота. */
export function mskHour(now: Date = new Date()): number {
  return msk(now).getUTCHours();
}

function parseDate(date: string): [number, number, number] {
  const [y, m, d] = date.split("-").map(Number);
  return [y as number, m as number, d as number];
}

function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/**
 * Дата + n месяцев. Число месяца сохраняется, а если такого нет — последнее
 * число: 31 августа + 6 месяцев = 28 (29) февраля, а не 3 марта.
 */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = parseDate(date);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month1 = (index % 12) + 1;
  const day = Math.min(d, daysInMonth(year, month1));
  return `${year}-${pad(month1)}-${pad(day)}`;
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = parseDate(date);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** Сколько дней от a до b (b − a), обе — «YYYY-MM-DD». */
export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = parseDate(a);
  const [by, bm, bd] = parseDate(b);
  return Math.round(
    (Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000,
  );
}

/** «6 июня 2027». */
export function formatDateLong(date: string): string {
  const [y, m, d] = parseDate(date);
  return `${d} ${MONTHS_GEN[m - 1]} ${y}`;
}

/** «06.06.2027». */
export function formatDateShort(date: string): string {
  const [y, m, d] = parseDate(date);
  return `${pad(d)}.${pad(m)}.${y}`;
}

/** Момент (ISO) → «06.12.2026 18:30» по Москве. */
export function formatMoment(iso: string): string {
  const m = msk(new Date(iso));
  return `${pad(m.getUTCDate())}.${pad(m.getUTCMonth() + 1)}.${m.getUTCFullYear()} ${pad(m.getUTCHours())}:${pad(m.getUTCMinutes())}`;
}

/** Момент (ISO) → «06.12» по Москве — для коротких строк истории. */
export function formatDayMonth(iso: string): string {
  const m = msk(new Date(iso));
  return `${pad(m.getUTCDate())}.${pad(m.getUTCMonth() + 1)}`;
}

/** Момент (ISO) → дата «YYYY-MM-DD» по Москве. */
export function isoToMskDate(iso: string): string {
  return mskDate(new Date(iso));
}

/** «Декабрь 2026» по ключу месяца «2026-12». */
export function formatMonth(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return `${MONTHS_NOM[(m as number) - 1]} ${y}`;
}

/**
 * Дата и время доставки, как их пишет человек: «31.12 18:00»,
 * «31.12.2026 18:00», «31.12 в 9:30», «завтра 10:00», «сегодня 21:00».
 * Время — московское. Без года: ближайшее будущее такое число.
 * Возвращает момент (UTC) или null, если не разобрали.
 */
export function parseMskDateTime(
  input: string,
  now: Date = new Date(),
): Date | null {
  const text = input.trim().toLowerCase().replace(/\s+/g, " ");
  const time = text.match(/(\d{1,2})[:.](\d{2})\s*$/);
  if (!time) return null;
  const hh = Number(time[1]);
  const mm = Number(time[2]);
  if (hh > 23 || mm > 59) return null;
  const datePart = text
    .slice(0, time.index)
    // «31.12 в 9:30». Не \b: в JS он не видит границ кириллических слов.
    .replace(/(^|\s)в\s*$/, "")
    .trim();

  const today = mskDate(now);
  let date: string | null = null;
  if (datePart === "сегодня") date = today;
  else if (datePart === "завтра") date = addDays(today, 1);
  else if (datePart === "послезавтра") date = addDays(today, 2);
  else {
    const dm = datePart.match(/^(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?$/);
    if (!dm) return null;
    const d = Number(dm[1]);
    const m = Number(dm[2]);
    let y = dm[3] ? Number(dm[3]) : Number(today.slice(0, 4));
    if (y < 100) y += 2000;
    if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
    date = `${y}-${pad(m)}-${pad(d)}`;
    // Без года и число уже прошло — значит, следующий год (31.01 в декабре).
    if (!dm[3] && date < today) {
      y += 1;
      if (d > daysInMonth(y, m)) return null;
      date = `${y}-${pad(m)}-${pad(d)}`;
    }
  }
  const [y, m, d] = parseDate(date);
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - MSK_OFFSET_MS);
}
