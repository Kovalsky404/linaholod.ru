// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  addMonths,
  daysBetween,
  formatDateLong,
  mskDate,
  parseMskDateTime,
} from "./dates";
import {
  checkName,
  checkWish,
  cleanText,
  normalizeCode,
  parseAmount,
} from "./text";

describe("даты по Москве", () => {
  it("день по Москве, а не по UTC", () => {
    // 22:30 UTC 31 декабря = 01:30 1 января по Москве
    expect(mskDate(new Date("2026-12-31T22:30:00Z"))).toBe("2027-01-01");
  });

  it("+6 месяцев: несуществующее число — последнее в месяце", () => {
    expect(addMonths("2026-12-06", 6)).toBe("2027-06-06");
    expect(addMonths("2026-08-31", 6)).toBe("2027-02-28");
    expect(addMonths("2027-08-31", 6)).toBe("2028-02-29");
    expect(addMonths("2026-11-30", 3)).toBe("2027-02-28");
  });

  it("дни между датами и длинная дата", () => {
    expect(daysBetween("2026-12-06", "2027-01-05")).toBe(30);
    expect(formatDateLong("2027-06-06")).toBe("6 июня 2027");
  });

  it("разбирает время доставки как его пишут", () => {
    const now = new Date("2026-12-06T12:00:00Z"); // 15:00 по Москве
    expect(parseMskDateTime("31.12 18:00", now)?.toISOString()).toBe(
      "2026-12-31T15:00:00.000Z",
    );
    expect(parseMskDateTime("31.12 в 9:30", now)?.toISOString()).toBe(
      "2026-12-31T06:30:00.000Z",
    );
    expect(parseMskDateTime("завтра 10:00", now)?.toISOString()).toBe(
      "2026-12-07T07:00:00.000Z",
    );
    // Без года и число прошло — следующий год
    expect(parseMskDateTime("05.01 12:00", now)?.toISOString()).toBe(
      "2027-01-05T09:00:00.000Z",
    );
    expect(parseMskDateTime("31.02 12:00", now)).toBeNull();
    expect(parseMskDateTime("когда-нибудь", now)).toBeNull();
    expect(parseMskDateTime("31.12", now)).toBeNull();
  });
});

describe("суммы и коды", () => {
  it("сумма как в чате", () => {
    expect(parseAmount("15000")).toBe(15000);
    expect(parseAmount("15 000 ₽")).toBe(15000);
    expect(parseAmount("15к")).toBe(15000);
    expect(parseAmount("2,5 тыс")).toBe(2500);
    expect(parseAmount("пятнадцать")).toBeNull();
    expect(parseAmount("15000.50")).toBeNull();
  });

  it("код: регистр, пробелы, русская раскладка", () => {
    expect(normalizeCode("lh-k7m2q")).toBe("LH-K7M2Q");
    expect(normalizeCode("LH K7M2Q")).toBe("LH-K7M2Q");
    expect(normalizeCode("к7м2q")).toBe("LH-K7M2Q");
    expect(normalizeCode("LH-K7M2")).toBeNull();
    expect(normalizeCode("Анна")).toBeNull();
    // 0 и O в коде не бывает — опечатку не принимаем за код
    expect(normalizeCode("LH-K0M2Q")).toBeNull();
  });
});

describe("тексты на картинке", () => {
  it("эмодзи остаются целыми, пробелы и переводы строк схлопываются", () => {
    expect(cleanText("С днём рождения! 🎉🎂  \n Обнимаю ❤️")).toBe(
      "С днём рождения! 🎉🎂 Обнимаю ❤️",
    );
    expect(cleanText("👍🏽")).toBe("👍🏽");
    // Склейка семьи и тег-флаг — служебные знаки внутри эмодзи не теряются
    expect(cleanText("👨‍👩‍👧")).toBe("👨‍👩‍👧");
    expect(cleanText("🏴󠁧󠁢󠁳󠁣󠁴󠁿")).toBe("🏴󠁧󠁢󠁳󠁣󠁴󠁿");
    // А невидимые знаки в словах — убираем
    expect(cleanText("сло­во​")).toBe("слово");
  });

  it("пожелание — до 15 слов, эмодзи словами не считаются", () => {
    expect(checkWish("Пусть каждый день будет стильным").ok).toBe(true);
    const long = Array.from({ length: 16 }, (_, i) => `слово${i}`).join(" ");
    const res = checkWish(long);
    expect(res.ok).toBe(false);
    expect(!res.ok && res.error).toContain("16 слов");
    const fifteen = Array.from({ length: 15 }, (_, i) => `слово${i}`).join(" ");
    expect(checkWish(`${fifteen} ✨ 🎄`).ok).toBe(true);
    expect(checkWish("🎉")).toEqual({ ok: true, value: "🎉" });
  });

  it("имя — до 40 знаков", () => {
    expect(checkName("Для Анны")).toEqual({ ok: true, value: "Для Анны" });
    expect(checkName("x".repeat(41)).ok).toBe(false);
  });
});
