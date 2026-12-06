// @vitest-environment node
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  CAPTION_LIMIT,
  cardText,
  clientCaption,
  visibleLength,
} from "./messages";
import { emojiFile, renderCardPhoto, renderCertificate } from "./render";
import type { Certificate } from "./store";
import { NAME_MAX_CHARS, WISH_MAX_CHARS } from "./text";

const base: Certificate = {
  id: 1,
  code: "LH-7K2QF",
  token: "abcdefghijklmnopqr",
  design: "tree",
  nominal: 25000,
  showAmount: true,
  recipient: "Для Анны 🎄",
  sender: "С любовью, Максим",
  wish: "С Новым годом! Пусть гардероб радует каждый день ✨",
  buyer: "Мария, +7 999 123-45-67",
  issuedAt: "2026-12-07T10:00:00.000Z",
  expiresOn: "2027-06-07",
  deliverAt: null,
  deliveredAt: null,
  cancelledAt: null,
  cancelReason: null,
  expiryRemindedOn: null,
  createdBy: 8375443421,
  version: 1,
  redeemed: 0,
  balance: 25000,
  status: "active",
};

describe("подпись под открыткой", () => {
  it("всё на месте: имена как ввели, сумма, номер для копирования, условия под катом", () => {
    const caption = clientCaption(base);
    expect(caption).toContain("💌 <b>Для Анны 🎄</b>");
    expect(caption).toContain(
      "<blockquote><i>С Новым годом! Пусть гардероб радует каждый день ✨</i></blockquote>",
    );
    expect(caption).toContain("<i>С любовью, Максим</i>");
    expect(caption).toContain("Номинал: <b>25 000 ₽</b>");
    expect(caption).toContain("<code>LH-7K2QF</code>");
    expect(caption).toContain("7 июня 2027");
    expect(caption).toContain("<blockquote expandable>");
    expect(caption).toContain("https://linaholod.ru/c/abcdefghijklmnopqr");
  });

  it("без суммы, без имён — лишних строк нет", () => {
    const caption = clientCaption({
      ...base,
      showAmount: false,
      recipient: null,
      sender: null,
      wish: null,
    });
    expect(caption).not.toContain("Номинал");
    expect(caption).not.toContain("25 000");
    expect(caption).not.toContain("💌");
    expect(caption).not.toContain("<blockquote><i>");
  });

  it("HTML в именах экранируется", () => {
    const caption = clientCaption({ ...base, recipient: "<b>Аня</b> & Co" });
    expect(caption).toContain("&lt;b&gt;Аня&lt;/b&gt; &amp; Co");
  });

  it("самые длинные поля влезают в лимит подписи Telegram", () => {
    const caption = clientCaption({
      ...base,
      nominal: 500000,
      recipient: "Я".repeat(NAME_MAX_CHARS),
      sender: "М".repeat(NAME_MAX_CHARS),
      wish: "ж".repeat(WISH_MAX_CHARS),
    });
    expect(visibleLength(caption)).toBeLessThanOrEqual(CAPTION_LIMIT);
  });
});

describe("служебная карточка", () => {
  it("статус значком, номер для копирования, история под катом", () => {
    const text = cardText(
      { ...base, balance: 10000, redeemed: 15000, status: "partial" },
      [
        {
          id: 1,
          certificateId: 1,
          kind: "issue",
          amount: 25000,
          note: null,
          refId: null,
          createdAt: "2026-12-07T10:00:00.000Z",
          createdBy: 1,
          reversed: false,
        },
      ],
      new Date("2026-12-07T12:00:00Z"),
    );
    expect(text).toContain(
      "<code>LH-7K2QF</code> · 🟡 <b>Частично использован</b>",
    );
    expect(text).toContain("Остаток: <b>10 000 ₽</b> из 25 000 ₽");
    expect(text).toContain("<blockquote expandable>📜 <b>История</b>");
  });
});

describe("эмодзи на открытке — набор Apple", () => {
  it("находит значок с вариантом и без, с тоном кожи, склейкой и флагом", () => {
    const name = (s: string) => emojiFile(s)?.split(/[\\/]/).pop() ?? null;
    expect(name("❤️")).toBe("2764-fe0f.png");
    expect(name("❤")).toBe("2764-fe0f.png");
    expect(name("👍🏽")).toBe("1f44d-1f3fd.png");
    expect(name("👨‍👩‍👧")).toBe("1f468-200d-1f469-200d-1f467.png");
    expect(name("🏴󠁧󠁢󠁳󠁣󠁴󠁿")).toBe("1f3f4-e0067-e0062-e0073-e0063-e0074-e007f.png");
    expect(name("1️⃣")).toBe("0031-fe0f-20e3.png");
    expect(name("★")).toBeNull();
  });

  it("открытка с эмодзи рисуется, «карточка» — с полями вокруг", async () => {
    const image = await renderCertificate({
      design: "tree",
      amount: 25000,
      recipient: "Для Анны 🎄",
      sender: "С любовью, Максим 🫶",
      wish: "С Новым годом! ✨ Пусть гардероб радует каждый день ❤️",
      code: "LH-7K2QF",
      expiresOn: "2027-06-07",
    });
    const card = await renderCardPhoto(image);
    const meta = await sharp(card).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(1536 + 2 * 176);
    expect(meta.height).toBe(1024 + 2 * 154);
    // Угол кадра — белое поле
    const { data } = await sharp(card)
      .extract({ left: 4, top: 4, width: 1, height: 1 })
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect([...data]).toEqual([255, 255, 255]);
  });
});
