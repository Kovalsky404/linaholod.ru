import { adminIds, botToken } from "@/lib/cert/config";
import { dbPath, getDb } from "@/lib/cert/store";
import { createBot, setupChat } from "./app";
import { tick } from "./scheduler";

/**
 * Точка входа бота сертификатов. На сервере — служба linaholod-bot
 * (deploy/systemd/linaholod-bot.service), запускается `node bot.mjs` из
 * рабочего каталога сайта. Сборка — `npm run build:bot`.
 *
 * ВАЖНО: бот работает в одной копии. Запущенный локально с тем же токеном,
 * он перехватит сообщения у серверного (Telegram отдаёт обновления одному
 * получателю), поэтому локально — только с отдельным тестовым ботом.
 */

const TICK_MS = 60_000;

async function main() {
  const token = botToken();
  const admins = adminIds();
  if (!admins.length) throw new Error("Не задан CERT_ADMIN_IDS");

  const db = getDb();
  const deps = { db, now: () => new Date() };
  const bot = createBot(token, deps);

  await bot.init();
  console.log(
    `[bot] @${bot.botInfo.username}, база ${dbPath()}, админов ${admins.length}`,
  );

  // Команды и кнопка «Таблица» — только в чатах админов: чужим они ни к чему.
  for (const chatId of admins) {
    try {
      await setupChat(bot.api, chatId);
    } catch (error) {
      // Человек ещё не открывал бота — Telegram не даёт настроить его чат.
      console.warn(
        `[bot] меню для ${chatId} не настроено:`,
        (error as Error).message,
      );
    }
  }

  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await tick(bot.api, db);
    } catch (error) {
      console.error("[scheduler]", error);
    } finally {
      running = false;
    }
  }, TICK_MS);

  const stop = async (signal: string) => {
    console.log(`[bot] ${signal}, останавливаюсь`);
    clearInterval(timer);
    await bot.stop();
    db.close();
    process.exit(0);
  };
  process.once("SIGINT", () => void stop("SIGINT"));
  process.once("SIGTERM", () => void stop("SIGTERM"));

  await bot.start({
    drop_pending_updates: false,
    allowed_updates: ["message", "callback_query"],
    onStart: () => console.log("[bot] слушаю обновления"),
  });
}

main().catch((error) => {
  console.error("[bot] не запустился:", error);
  process.exit(1);
});
