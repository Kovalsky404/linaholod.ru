import { Bot, GrammyError, Keyboard, type Api, type Context } from "grammy";
import type { BotConfig } from "grammy";
import { CONTACT_URL, adminAppUrl, isAdmin } from "@/lib/cert/config";
import { CertError } from "@/lib/cert/store";
import { cardCallback, cardInput, showCard } from "./card";
import {
  listCallback,
  runSearch,
  sendExport,
  showFilters,
  showHealth,
  showStats,
} from "./lists";
import { clearState, getState } from "./state";
import { startWizard, wizardCallback, wizardText, type Deps } from "./wizard";

/**
 * Бот сертификатов — рабочий инструмент Лины: выпуск именных сертификатов,
 * списания, поиск, итоги. Пускает только ID из CERT_ADMIN_IDS; остальным
 * отвечает, куда писать, чтобы записаться.
 */

export const MENU = {
  new: "Новый сертификат",
  find: "Найти",
  lists: "Списки",
  stats: "Итоги",
  export: "Выгрузка",
} as const;

export const mainKeyboard = new Keyboard()
  .text(MENU.new)
  .row()
  .text(MENU.find)
  .text(MENU.lists)
  .row()
  .text(MENU.stats)
  .text(MENU.export)
  .resized()
  .persistent();

const HELP = [
  "<b>Бот сертификатов lina H.</b>",
  "",
  "• <b>Новый сертификат</b> — восемь коротких шагов, превью картинки, выпуск. Готовый сертификат перешлите клиенту.",
  "• <b>Найти</b> — просто пришлите код (LH-…), имя или телефон в любой момент.",
  "• В карточке сертификата: списать, отменить списание, продлить, исправить, аннулировать, отправить ещё раз.",
  "• <b>Списки</b> — действующие, истекающие, использованные…",
  "• <b>Итоги</b> — сколько продано и сколько ещё на руках у клиентов.",
  "• <b>Выгрузка</b> — всё в Excel.",
  "• Кнопка «Таблица» слева от поля ввода — та же база удобной таблицей.",
  "",
  "За 14 дней до конца срока напомню о сертификатах с остатком.",
  "/cancel — прервать то, что начато.",
].join("\n");

/**
 * Команды и кнопка «Таблица» слева от поля ввода — только в чатах своих.
 * Telegram даёт настроить чат лишь после того, как человек открыл бота,
 * поэтому зовём и при запуске, и на /start.
 */
export async function setupChat(api: Api, chatId: number): Promise<void> {
  await api.setMyCommands(
    [
      { command: "new", description: "Новый сертификат" },
      { command: "list", description: "Списки" },
      { command: "stats", description: "Итоги" },
      { command: "export", description: "Выгрузка в Excel" },
      { command: "cancel", description: "Прервать начатое" },
      { command: "help", description: "Что умеет бот" },
    ],
    { scope: { type: "chat", chat_id: chatId } },
  );
  await api.setChatMenuButton({
    chat_id: chatId,
    menu_button: {
      type: "web_app",
      text: "Таблица",
      web_app: { url: adminAppUrl() },
    },
  });
}

export function createBot(
  token: string,
  deps: Deps,
  options: { botInfo?: BotConfig<Context>["botInfo"] } = {},
): Bot {
  const bot = new Bot(
    token,
    options.botInfo ? { botInfo: options.botInfo } : {},
  );

  // Только личные чаты и только свои.
  bot.use(async (ctx, next) => {
    if (ctx.chat && ctx.chat.type !== "private") return;
    if (!isAdmin(ctx.from?.id)) {
      if (ctx.message)
        await ctx.reply(
          `Это служебный бот lina H. Чтобы записаться к стилисту или купить сертификат, напишите сюда: ${CONTACT_URL}`,
        );
      else if (ctx.callbackQuery) await ctx.answerCallbackQuery();
      return;
    }
    await next();
  });

  // Ошибки, понятные человеку (CertError), — ответом; остальные — в лог.
  bot.use(async (ctx, next) => {
    try {
      await next();
    } catch (error) {
      if (error instanceof CertError) {
        if (ctx.callbackQuery)
          await ctx
            .answerCallbackQuery({ text: error.message, show_alert: true })
            .catch(() => {});
        else await ctx.reply(error.message);
        return;
      }
      await ctx
        .reply(
          "Что-то пошло не так — попробуйте ещё раз. Если повторится, напишите администратору.",
        )
        .catch(() => {});
      throw error;
    }
  });

  bot.command("start", async (ctx) => {
    const payload = ctx.match?.trim();
    const card = payload?.match(/^c(\d+)$/);
    if (card) return showCard(ctx, deps, Number(card[1]));
    await setupChat(ctx.api, ctx.chat.id).catch((error: Error) =>
      console.warn(`[bot] меню для ${ctx.chat.id}:`, error.message),
    );
    await ctx.reply(HELP, { parse_mode: "HTML", reply_markup: mainKeyboard });
  });
  bot.command("help", (ctx) =>
    ctx.reply(HELP, { parse_mode: "HTML", reply_markup: mainKeyboard }),
  );
  bot.command("cancel", async (ctx) => {
    clearState(deps.db, ctx.from!.id);
    await ctx.reply("Хорошо, отменил. Можно начинать заново.", {
      reply_markup: mainKeyboard,
    });
  });
  bot.command("new", (ctx) =>
    startWizard(ctx, deps, getState(deps.db, ctx.from!.id)),
  );
  bot.command("list", (ctx) => showFilters(ctx, deps));
  bot.command("stats", (ctx) => showStats(ctx, deps));
  bot.command("export", (ctx) => sendExport(ctx, deps));
  bot.command("health", (ctx) => showHealth(ctx, deps));

  bot.on("callback_query:data", async (ctx) => {
    const data = ctx.callbackQuery.data;
    const state = getState(deps.db, ctx.from.id);
    if (data.startsWith("w:")) return wizardCallback(ctx, deps, state, data);
    if (data.startsWith("c:")) return cardCallback(ctx, deps, data);
    if (data.startsWith("l:")) return listCallback(ctx, deps, data);
    await ctx.answerCallbackQuery();
  });

  bot.on("message:text", async (ctx) => {
    const text = ctx.message.text;
    const userId = ctx.from.id;
    // Кнопки главного меню работают всегда и не сбрасывают начатое.
    switch (text) {
      case MENU.new:
        return startWizard(ctx, deps, getState(deps.db, userId));
      case MENU.find:
        return ctx.reply(
          "Пришлите код сертификата (LH-…), имя получателя или покупателя, телефон — найду.",
        );
      case MENU.lists:
        return showFilters(ctx, deps);
      case MENU.stats:
        return showStats(ctx, deps);
      case MENU.export:
        return sendExport(ctx, deps);
    }
    if (text.startsWith("/")) {
      await ctx.reply("Не знаю такой команды. /help — что я умею.");
      return;
    }
    const state = getState(deps.db, userId);
    if (state?.kind === "wizard") return wizardText(ctx, deps, state, text);
    if (state) return cardInput(ctx, deps, state, text);
    return runSearch(ctx, deps, text);
  });

  bot.on("message", (ctx) =>
    ctx.reply(
      "Понимаю только текст и кнопки. Чтобы найти сертификат — пришлите код или имя.",
    ),
  );

  bot.catch((err) => {
    const e = err.error;
    const where = `update ${err.ctx.update.update_id}`;
    if (e instanceof GrammyError)
      console.error(`[bot] ${where}: Telegram: ${e.description}`);
    else console.error(`[bot] ${where}:`, e);
  });

  return bot;
}

export type { Context };
