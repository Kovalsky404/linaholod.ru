import { InlineKeyboard, type Context } from "grammy";
import {
  formatDayMonth,
  formatMoment,
  parseMskDateTime,
} from "@/lib/cert/dates";
import { findDesign } from "@/lib/cert/designs";
import { cardText } from "@/lib/cert/messages";
import {
  CertError,
  FIELD_LABEL,
  cancel,
  editField,
  extend,
  getById,
  isUsable,
  markDelivered,
  operationsOf,
  redeem,
  restore,
  reverseRedemption,
  type Certificate,
  type EditableField,
} from "@/lib/cert/store";
import {
  BUYER_MAX_CHARS,
  MAX_AMOUNT,
  MIN_AMOUNT,
  NOTE_MAX_CHARS,
  checkFreeText,
  checkName,
  checkWish,
  formatRub,
  isValidAmount,
  parseAmount,
} from "@/lib/cert/text";
import { dropKeyboard, sendPackage } from "./deliver";
import { clearState, getState, setState, type State } from "./state";
import { designKeyboard, sendDesignGrid, type Deps } from "./wizard";

/**
 * Карточка сертификата и всё, что с ним делают после выпуска: списание,
 * отмена списания, продление, правка, аннулирование, повторная отправка.
 * Кнопки карточки: «c:<id>:<действие>[:<аргумент>]».
 */

const rub = (n: number) => `${formatRub(n)} ₽`;

function cardKeyboard(c: Certificate, hasRedeems: boolean): InlineKeyboard {
  const kb = new InlineKeyboard();
  if (isUsable(c.status)) kb.text("➖ Списать", `c:${c.id}:r`);
  if (!c.cancelledAt) kb.text("📤 Отправить", `c:${c.id}:s`);
  kb.row();
  if (!c.cancelledAt) {
    kb.text("✏️ Исправить", `c:${c.id}:e`)
      .text("⏳ Продлить", `c:${c.id}:x`)
      .row();
    if (hasRedeems) kb.text("↩️ Отменить списание", `c:${c.id}:u`).row();
    kb.text("⛔ Аннулировать", `c:${c.id}:k`);
  } else {
    kb.text("♻️ Вернуть из аннулированных", `c:${c.id}:rs`);
  }
  return kb.text("🔄", `c:${c.id}:o`);
}

export async function showCard(
  ctx: Context,
  deps: Deps,
  id: number,
  note?: string,
) {
  const cert = getById(deps.db, id, deps.now());
  if (!cert) {
    await ctx.reply("Сертификат не найден.");
    return;
  }
  const ops = operationsOf(deps.db, id);
  const hasRedeems = ops.some((o) => o.kind === "redeem" && !o.reversed);
  await ctx.reply(
    `${note ? `${note}\n\n` : ""}${cardText(cert, ops, deps.now())}`,
    {
      parse_mode: "HTML",
      reply_markup: cardKeyboard(cert, hasRedeems),
      link_preview_options: { is_disabled: true },
    },
  );
}

/** Нажатие кнопки карточки. */
export async function cardCallback(ctx: Context, deps: Deps, data: string) {
  const userId = ctx.from!.id;
  const chatId = ctx.chat!.id;
  const messageId = ctx.callbackQuery?.message?.message_id;
  const [, idRaw, action, arg] = data.split(":");
  const id = Number(idRaw);
  const cert = getById(deps.db, id, deps.now());
  if (!cert) {
    await ctx.answerCallbackQuery({ text: "Сертификат не найден." });
    return;
  }
  await ctx.answerCallbackQuery();
  const now = deps.now();

  switch (action) {
    case "o": // открыть карточку заново (и выйти из ввода, если был)
      clearState(deps.db, userId);
      await dropKeyboard(ctx.api, chatId, messageId);
      return showCard(ctx, deps, id);

    case "s": {
      await dropKeyboard(ctx.api, chatId, messageId);
      await ctx.replyWithChatAction("upload_photo");
      await sendPackage(ctx.api, chatId, cert);
      if (cert.deliverAt && !cert.deliveredAt) markDelivered(deps.db, id, now);
      return;
    }

    case "r": {
      if (!isUsable(cert.status))
        throw new CertError("Списать нельзя: сертификат не действует.");
      await dropKeyboard(ctx.api, chatId, messageId);
      const msg = await ctx.reply(
        `<b>Списание с ${cert.code}</b>\nОстаток ${rub(cert.balance)}. Сколько списать? Напишите сумму.`,
        {
          parse_mode: "HTML",
          reply_markup: new InlineKeyboard()
            .text(`Весь остаток (${rub(cert.balance)})`, `c:${id}:ra`)
            .row()
            .text("Отмена", `c:${id}:o`),
        },
      );
      setState(deps.db, userId, {
        kind: "redeem",
        certId: id,
        step: "amount",
        promptId: msg.message_id,
      });
      return;
    }
    case "ra":
      return redeemAmount(ctx, deps, id, cert.balance);
    case "rn": // без комментария
      return redeemConfirm(ctx, deps, id, null);
    case "rok": {
      const state = getState(deps.db, userId);
      if (
        state?.kind !== "redeem" ||
        state.certId !== id ||
        state.step !== "confirm" ||
        !state.amount
      )
        throw new CertError("Списание уже проведено или отменено.");
      clearState(deps.db, userId);
      await dropKeyboard(ctx.api, chatId, messageId);
      const after = redeem(
        deps.db,
        id,
        state.amount,
        state.note ?? null,
        userId,
        now,
      );
      return showCard(
        ctx,
        deps,
        id,
        `✅ Списано ${rub(state.amount)}. Остаток ${rub(after.balance)}.`,
      );
    }

    case "u": {
      const ops = operationsOf(deps.db, id).filter(
        (o) => o.kind === "redeem" && !o.reversed,
      );
      if (!ops.length) throw new CertError("Отменять нечего: списаний нет.");
      await dropKeyboard(ctx.api, chatId, messageId);
      const kb = new InlineKeyboard();
      for (const op of ops.slice(-8))
        kb.text(
          `${formatDayMonth(op.createdAt)} · ${rub(op.amount ?? 0)}${op.note ? ` · ${op.note.slice(0, 20)}` : ""}`,
          `c:${id}:uo:${op.id}`,
        ).row();
      kb.text("Отмена", `c:${id}:o`);
      await ctx.reply(
        "Какое списание отменить? Сумма вернётся на сертификат, в истории останутся обе записи.",
        {
          reply_markup: kb,
        },
      );
      return;
    }
    case "uo": {
      await dropKeyboard(ctx.api, chatId, messageId);
      const after = reverseRedemption(deps.db, Number(arg), userId, now);
      return showCard(
        ctx,
        deps,
        id,
        `↩️ Списание отменено. Остаток ${rub(after.balance)}.`,
      );
    }

    case "x": {
      await dropKeyboard(ctx.api, chatId, messageId);
      await ctx.reply(
        `Продлить ${cert.code}? Сейчас действует до ${cert.expiresOn.split("-").reverse().join(".")}.`,
        {
          reply_markup: new InlineKeyboard()
            .text("+1 месяц", `c:${id}:xm:1`)
            .text("+3 месяца", `c:${id}:xm:3`)
            .text("+6 месяцев", `c:${id}:xm:6`)
            .row()
            .text("Отмена", `c:${id}:o`),
        },
      );
      return;
    }
    case "xm": {
      await dropKeyboard(ctx.api, chatId, messageId);
      const after = extend(deps.db, id, Number(arg), userId, now);
      return showCard(
        ctx,
        deps,
        id,
        `⏳ Продлён до ${after.expiresOn.split("-").reverse().join(".")}.`,
      );
    }

    case "k": {
      await dropKeyboard(ctx.api, chatId, messageId);
      const msg = await ctx.reply(
        `Аннулировать ${cert.code}? Напишите причину (например, «возврат денег») или нажмите кнопку. Вернуть можно будет из карточки.`,
        {
          reply_markup: new InlineKeyboard()
            .text("Без причины", `c:${id}:kn`)
            .row()
            .text("Отмена", `c:${id}:o`),
        },
      );
      setState(deps.db, userId, {
        kind: "cancel",
        certId: id,
        promptId: msg.message_id,
      });
      return;
    }
    case "kn":
      clearState(deps.db, userId);
      await dropKeyboard(ctx.api, chatId, messageId);
      cancel(deps.db, id, null, userId, now);
      return showCard(ctx, deps, id, "⛔ Аннулирован.");
    case "rs":
      await dropKeyboard(ctx.api, chatId, messageId);
      restore(deps.db, id, userId, now);
      return showCard(ctx, deps, id, "♻️ Сертификат снова действует.");

    case "e": {
      await dropKeyboard(ctx.api, chatId, messageId);
      const kb = new InlineKeyboard()
        .text("Кому", `c:${id}:ef:recipient`)
        .text("От кого", `c:${id}:ef:sender`)
        .text("Пожелание", `c:${id}:ef:wish`)
        .row()
        .text("Дизайн", `c:${id}:ef:design`)
        .text("Номинал", `c:${id}:ef:nominal`)
        .text(
          cert.showAmount ? "Скрыть сумму" : "Показать сумму",
          `c:${id}:ef:showAmount`,
        )
        .row()
        .text("Покупатель", `c:${id}:ef:buyer`);
      if (cert.deliverAt && !cert.deliveredAt)
        kb.text("Время доставки", `c:${id}:ef:deliverAt`);
      kb.row().text("Отмена", `c:${id}:o`);
      await ctx.reply(
        `Что исправить в ${cert.code}? Код и ссылка останутся прежними. Если поменяется картинка — после правки нажмите «Отправить» и перешлите новую.`,
        { reply_markup: kb },
      );
      return;
    }
    case "ef":
      return editStart(ctx, deps, cert, arg as EditableField);
    case "ed": // выбран новый дизайн
      if (!arg || !findDesign(arg)) return;
      await dropKeyboard(ctx.api, chatId, messageId);
      editField(deps.db, id, "design", arg, userId, now);
      clearState(deps.db, userId);
      return showCard(
        ctx,
        deps,
        id,
        `✏️ Дизайн: ${findDesign(arg)!.name}. Нажмите «Отправить», чтобы получить новую картинку.`,
      );
    case "ex": // очистить поле
      if (arg !== "recipient" && arg !== "sender" && arg !== "wish") return;
      await dropKeyboard(ctx.api, chatId, messageId);
      editField(deps.db, id, arg, null, userId, now);
      clearState(deps.db, userId);
      return showCard(ctx, deps, id, `✏️ ${FIELD_LABEL[arg]}: убрано.`);
  }
}

async function editStart(
  ctx: Context,
  deps: Deps,
  cert: Certificate,
  field: EditableField,
) {
  const userId = ctx.from!.id;
  const chatId = ctx.chat!.id;
  await dropKeyboard(ctx.api, chatId, ctx.callbackQuery?.message?.message_id);
  if (field === "showAmount") {
    editField(
      deps.db,
      cert.id,
      "showAmount",
      !cert.showAmount,
      userId,
      deps.now(),
    );
    return showCard(
      ctx,
      deps,
      cert.id,
      `✏️ Сумма на картинке: ${cert.showAmount ? "скрыта" : "показана"}. Нажмите «Отправить», чтобы получить новую картинку.`,
    );
  }
  if (field === "design") {
    const msg = await sendDesignGrid(
      ctx,
      deps,
      `Новый дизайн для ${cert.code}:`,
      designKeyboard(`c:${cert.id}:ed:`).row().text("Отмена", `c:${cert.id}:o`),
    );
    setState(deps.db, userId, {
      kind: "edit",
      certId: cert.id,
      field,
      promptId: msg.message_id,
    });
    return;
  }
  const prompts: Partial<Record<EditableField, string>> = {
    recipient: "Как подписать получателя? Например: Для Анны.",
    sender: "От кого? Например: от Максима.",
    wish: "Новое пожелание — до 15 слов.",
    nominal: `Новый номинал — от ${formatRub(MIN_AMOUNT)} до ${formatRub(MAX_AMOUNT)} ₽.`,
    buyer: "Покупатель — имя и контакт.",
    deliverAt: "Новые дата и время доставки по Москве, например 31.12 18:00.",
  };
  const kb = new InlineKeyboard();
  if (field === "recipient" || field === "sender" || field === "wish")
    kb.text("Убрать совсем", `c:${cert.id}:ex:${field}`).row();
  kb.text("Отмена", `c:${cert.id}:o`);
  const msg = await ctx.reply(prompts[field] ?? "Новое значение:", {
    reply_markup: kb,
  });
  setState(deps.db, userId, {
    kind: "edit",
    certId: cert.id,
    field,
    promptId: msg.message_id,
  });
}

async function redeemAmount(
  ctx: Context,
  deps: Deps,
  id: number,
  amount: number,
) {
  const userId = ctx.from!.id;
  const cert = getById(deps.db, id, deps.now());
  if (!cert) return;
  if (amount > cert.balance)
    return ctx.reply(
      `На сертификате ${rub(cert.balance)} — напишите сумму не больше.`,
    );
  const state = getState(deps.db, userId);
  if (state?.kind === "redeem")
    await dropKeyboard(ctx.api, ctx.chat!.id, state.promptId);
  const msg = await ctx.reply(
    `Списываем ${rub(amount)}. За что? Например: <i>разбор гардероба</i>, <i>аренда платья</i>.`,
    {
      parse_mode: "HTML",
      reply_markup: new InlineKeyboard()
        .text("Без комментария", `c:${id}:rn`)
        .row()
        .text("Отмена", `c:${id}:o`),
    },
  );
  setState(deps.db, userId, {
    kind: "redeem",
    certId: id,
    step: "note",
    amount,
    promptId: msg.message_id,
  });
}

async function redeemConfirm(
  ctx: Context,
  deps: Deps,
  id: number,
  note: string | null,
) {
  const userId = ctx.from!.id;
  const state = getState(deps.db, userId);
  if (state?.kind !== "redeem" || state.certId !== id || !state.amount)
    throw new CertError("Списание уже проведено или отменено.");
  await dropKeyboard(ctx.api, ctx.chat!.id, state.promptId);
  const cert = getById(deps.db, id, deps.now());
  if (!cert) return;
  const msg = await ctx.reply(
    `Списать <b>${rub(state.amount)}</b> с ${cert.code}${note ? ` (${note})` : ""}?\nОстанется ${rub(cert.balance - state.amount)}.`,
    {
      parse_mode: "HTML",
      reply_markup: new InlineKeyboard()
        .text("✅ Списать", `c:${id}:rok`)
        .text("Отмена", `c:${id}:o`),
    },
  );
  setState(deps.db, userId, {
    ...state,
    step: "confirm",
    note,
    promptId: msg.message_id,
  });
}

/** Текст во время списания / правки / аннулирования. */
export async function cardInput(
  ctx: Context,
  deps: Deps,
  state: State,
  text: string,
) {
  const userId = ctx.from!.id;
  const now = deps.now();
  switch (state.kind) {
    case "redeem": {
      if (state.step === "amount") {
        const amount = parseAmount(text);
        if (amount === null || amount <= 0)
          return ctx.reply("Не понял сумму. Напишите число, например 15000.");
        return redeemAmount(ctx, deps, state.certId, amount);
      }
      if (state.step === "note") {
        const check = checkFreeText(text, NOTE_MAX_CHARS);
        if (!check.ok) return ctx.reply(check.error);
        return redeemConfirm(ctx, deps, state.certId, check.value);
      }
      return ctx.reply("Нажмите «Списать» или «Отмена» под сообщением выше.");
    }
    case "cancel": {
      const check = checkFreeText(text, NOTE_MAX_CHARS);
      if (!check.ok) return ctx.reply(check.error);
      clearState(deps.db, userId);
      await dropKeyboard(ctx.api, ctx.chat!.id, state.promptId);
      cancel(deps.db, state.certId, check.value, userId, now);
      return showCard(ctx, deps, state.certId, "⛔ Аннулирован.");
    }
    case "edit": {
      const { field, certId } = state;
      let value: string | number;
      if (field === "recipient" || field === "sender") {
        const check = checkName(text);
        if (!check.ok) return ctx.reply(check.error);
        value = check.value;
      } else if (field === "wish") {
        const check = checkWish(text);
        if (!check.ok) return ctx.reply(check.error);
        value = check.value;
      } else if (field === "buyer") {
        const check = checkFreeText(text, BUYER_MAX_CHARS);
        if (!check.ok) return ctx.reply(check.error);
        value = check.value;
      } else if (field === "nominal") {
        const amount = parseAmount(text);
        if (!isValidAmount(amount))
          return ctx.reply(
            `Номинал — число от ${formatRub(MIN_AMOUNT)} до ${formatRub(MAX_AMOUNT)}.`,
          );
        value = amount;
      } else if (field === "deliverAt") {
        const at = parseMskDateTime(text, now);
        if (!at || at.getTime() <= now.getTime())
          return ctx.reply(
            "Не понял дату или она уже прошла. Пример: 31.12 18:00.",
          );
        value = at.toISOString();
      } else {
        return ctx.reply("Выберите кнопкой.");
      }
      clearState(deps.db, userId);
      await dropKeyboard(ctx.api, ctx.chat!.id, state.promptId);
      editField(deps.db, certId, field, value, userId, now);
      const visual = field !== "buyer" && field !== "deliverAt";
      return showCard(
        ctx,
        deps,
        certId,
        `✏️ ${FIELD_LABEL[field]}: исправлено${field === "deliverAt" ? ` — ${formatMoment(String(value))}` : ""}.${visual ? " Нажмите «Отправить», чтобы получить новую картинку." : ""}`,
      );
    }
    default:
      return;
  }
}
