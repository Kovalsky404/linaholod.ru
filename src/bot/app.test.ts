// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Update } from "grammy/types";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { listAll, openDb, operationsOf, type Db } from "@/lib/cert/store";
import { MENU, createBot } from "./app";
import { tick } from "./scheduler";

/**
 * Бот целиком, но без Telegram: все вызовы API перехватываются и
 * записываются, ответы — правдоподобные заглушки. Картинки рисуются
 * по-настоящему (satori + sharp).
 */

const LINA = 8375443421;
const STRANGER = 111;
const dir = mkdtempSync(join(tmpdir(), "cert-bot-"));
process.env.CERT_ADMIN_IDS = `525241232,${LINA}`;
process.env.CERT_DB_PATH = join(dir, "certificates.db");
process.env.CERT_PUBLIC_URL = "https://linaholod.ru";

afterAll(() => rmSync(dir, { recursive: true, force: true }));

type Call = {
  method: string;
  payload: Record<string, unknown>;
  messageId?: number;
};

function setup(now = new Date("2026-12-06T12:00:00Z")) {
  const db: Db = openDb(":memory:");
  const bot = createBot(
    "123:TEST",
    { db, now: () => now },
    {
      botInfo: {
        id: 999,
        is_bot: true,
        first_name: "Сертификаты",
        username: "lina_cert_bot",
        can_join_groups: false,
        can_read_all_group_messages: false,
        supports_inline_queries: false,
        can_connect_to_business: false,
        has_main_web_app: false,
      } as never,
    },
  );
  const calls: Call[] = [];
  let messageId = 100;
  bot.api.config.use(async (_prev, method, payload) => {
    const sends = method.startsWith("send") && method !== "sendChatAction";
    const id = sends ? ++messageId : undefined;
    calls.push({
      method,
      payload: payload as Record<string, unknown>,
      messageId: id,
    });
    const message = {
      message_id: id,
      date: 0,
      chat: { id: LINA, type: "private" },
      ...(method === "sendPhoto"
        ? {
            photo: [
              {
                file_id: `photo-${id}`,
                file_unique_id: "u",
                width: 1,
                height: 1,
              },
            ],
          }
        : {}),
    };
    return { ok: true, result: sends ? message : true } as never;
  });

  let updateId = 0;
  const from = (id: number) => ({ id, is_bot: false, first_name: "Лина" });
  const text = (t: string, user = LINA) =>
    bot.handleUpdate({
      update_id: ++updateId,
      message: {
        message_id: ++messageId,
        date: 0,
        chat: { id: user, type: "private", first_name: "Лина" },
        from: from(user),
        text: t,
        ...(t.startsWith("/")
          ? {
              entities: [
                {
                  type: "bot_command",
                  offset: 0,
                  length: t.split(" ")[0]!.length,
                },
              ],
            }
          : {}),
      },
    } as Update);
  /** Нажать кнопку на последнем сообщении, где она есть. */
  const press = (data: string) => {
    const owner = [...calls]
      .reverse()
      .find(
        (c) =>
          c.messageId &&
          JSON.stringify(c.payload.reply_markup ?? "").includes(`"${data}"`),
      );
    if (!owner) throw new Error(`Нет кнопки ${data}`);
    return bot.handleUpdate({
      update_id: ++updateId,
      callback_query: {
        id: String(updateId),
        from: from(LINA),
        chat_instance: "x",
        data,
        message: {
          message_id: owner.messageId,
          date: 0,
          chat: { id: LINA, type: "private" },
        },
      },
    } as Update);
  };
  const last = (method: string) =>
    [...calls].reverse().find((c) => c.method === method);
  const texts = () =>
    calls
      .filter((c) => c.method === "sendMessage")
      .map((c) => String(c.payload.text));
  return { db, bot, calls, text, press, last, texts };
}

let t: ReturnType<typeof setup>;
beforeEach(() => {
  t = setup();
});

describe("доступ", () => {
  it("чужому — куда писать, а не меню", async () => {
    await t.text("/start", STRANGER);
    expect(t.texts().at(-1)).toContain("служебный бот lina H.");
    expect(t.texts().at(-1)).toContain("t.me/holod_styling");
  });
});

describe("мастер выпуска", () => {
  it("от «Новый сертификат» до готовой картинки с подписью", async () => {
    await t.text("/start");
    expect(t.last("sendMessage")?.payload.reply_markup).toBeTruthy();

    await t.text(MENU.new);
    expect(t.last("sendPhoto")?.payload.caption).toContain("Дизайн");
    await t.press("w:d:tree");
    await t.press("w:a:other");
    await t.text("слишком много денег");
    expect(t.texts().at(-1)).toContain("Не понял сумму");
    await t.text("30 000");
    await t.press("w:s:1");
    await t.text("Для Анны 🎄");
    await t.press("w:skip"); // без подписи «от кого»
    await t.text(Array.from({ length: 16 }, () => "слово").join(" "));
    expect(t.texts().at(-1)).toContain("16 слов");
    await t.text("Пусть Новый год будет самым стильным");
    await t.text("Мария, +7 999 123-45-67");
    await t.press("w:now");

    const preview = t.last("sendPhoto")!;
    expect(String(preview.payload.caption)).toContain(
      "Проверьте перед выпуском",
    );
    expect(String(preview.payload.caption)).toContain("Кому: Для Анны 🎄");
    expect(String(preview.payload.caption)).toContain("От кого: —");

    // Поправить пожелание прямо из превью — и вернуться к превью
    await t.press("w:e:wish");
    await t.text("С Новым годом!");
    expect(String(t.last("sendPhoto")!.payload.caption)).toContain(
      "«С Новым годом!»",
    );

    await t.press("w:ok");
    const [cert] = listAll(t.db);
    expect(cert).toMatchObject({
      design: "tree",
      nominal: 30000,
      recipient: "Для Анны 🎄",
      sender: null,
      wish: "С Новым годом!",
      buyer: "Мария, +7 999 123-45-67",
      createdBy: LINA,
    });
    const photo = t.calls.filter((c) => c.method === "sendPhoto").at(-1)!;
    expect(String(photo.payload.caption)).toContain(cert!.code);
    expect(String(photo.payload.caption)).toContain(`Номинал: <b>30 000 ₽</b>`);
    expect(String(photo.payload.caption)).toContain("💌 <b>Для Анны 🎄</b>");
    expect(String(photo.payload.caption)).toContain(
      `https://linaholod.ru/c/${cert!.token}`,
    );
    expect(t.last("sendDocument")).toBeTruthy();
  });

  it("без суммы: ни на подписи, ни в карточке-превью не «видна»", async () => {
    await t.text(MENU.new);
    await t.press("w:d:sky");
    await t.press("w:a:10000");
    await t.press("w:s:0");
    await t.press("w:skip");
    await t.press("w:skip");
    await t.press("w:skip");
    await t.text("Ольга @olga");
    await t.press("w:now");
    expect(String(t.last("sendPhoto")!.payload.caption)).toContain(
      "на картинке: нет",
    );
    await t.press("w:ok");
    const caption = String(
      t.calls.filter((c) => c.method === "sendPhoto").at(-1)!.payload.caption,
    );
    expect(caption).not.toContain("Номинал");
    expect(caption).not.toContain("10 000");
  });

  it("ко времени: сразу не шлёт, шлёт по расписанию", async () => {
    await t.text(MENU.new);
    await t.press("w:d:sky");
    await t.press("w:a:5000");
    await t.press("w:s:1");
    await t.press("w:skip");
    await t.press("w:skip");
    await t.press("w:skip");
    await t.text("Ольга @olga");
    await t.press("w:later");
    await t.text("31.12 18:00");
    await t.press("w:ok");
    expect(t.texts().at(-1)).toContain("31.12.2026 18:00");
    expect(t.last("sendDocument")).toBeUndefined();

    await tick(t.bot.api, t.db, new Date("2026-12-31T15:00:30Z"));
    expect(t.texts().some((x) => x.includes("Пора отправить сертификат"))).toBe(
      true,
    );
    expect(t.last("sendDocument")).toBeTruthy();
    expect(listAll(t.db)[0]!.deliveredAt).not.toBeNull();
  });
});

describe("после выпуска", () => {
  async function issue() {
    await t.text(MENU.new);
    await t.press("w:d:sky");
    await t.text("30000"); // сумму можно написать сразу, без «Другая»
    await t.press("w:s:1");
    await t.text("Для Анны");
    await t.press("w:skip");
    await t.press("w:skip");
    await t.text("Мария, +7 999 123-45-67");
    await t.press("w:now");
    await t.press("w:ok");
    return listAll(t.db)[0]!;
  }

  it("поиск по телефону → карточка → списание с комментарием", async () => {
    const cert = await issue();
    await t.text("89991234567");
    expect(t.texts().at(-1)).toContain(cert.code);
    await t.press(`c:${cert.id}:r`);
    await t.text("50 000");
    expect(t.texts().at(-1)).toContain("не больше");
    await t.text("15000");
    await t.text("разбор гардероба");
    expect(t.texts().at(-1)).toContain("Останется 15 000 ₽");
    await t.press(`c:${cert.id}:rok`);
    expect(t.texts().at(-1)).toContain("Списано 15 000 ₽");
    expect(operationsOf(t.db, cert.id).at(-1)).toMatchObject({
      kind: "redeem",
      amount: 15000,
      note: "разбор гардероба",
    });
    // повторное нажатие «Списать» на старом сообщении ничего не спишет
    await t.press(`c:${cert.id}:rok`);
    expect(listAll(t.db)[0]!.balance).toBe(15000);
  });

  it("исправить имя: код прежний, версия картинки новая", async () => {
    const cert = await issue();
    await t.text(cert.code);
    await t.press(`c:${cert.id}:e`);
    await t.press(`c:${cert.id}:ef:recipient`);
    await t.text("Для Анечки");
    const after = listAll(t.db)[0]!;
    expect(after.code).toBe(cert.code);
    expect(after.recipient).toBe("Для Анечки");
    expect(after.version).toBe(cert.version + 1);
  });

  it("итоги и выгрузка", async () => {
    await issue();
    await t.text(MENU.stats);
    expect(t.texts().at(-1)).toContain("Действуют: 1");
    await t.text(MENU.export);
    expect(
      t.calls.filter((c) => c.method === "sendDocument").length,
    ).toBeGreaterThanOrEqual(3);
  });
});
