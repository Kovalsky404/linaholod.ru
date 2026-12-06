import { InlineKeyboard, InputFile, type Context } from "grammy";
import {
  VALIDITY_MONTHS,
  addMonths,
  formatMoment,
  mskDate,
  parseMskDateTime,
} from "@/lib/cert/dates";
import { DESIGNS, findDesign } from "@/lib/cert/designs";
import {
  renderCardPhoto,
  renderCertificate,
  renderDesignGrid,
} from "@/lib/cert/render";
import {
  CertError,
  createCertificate,
  getMeta,
  markDelivered,
  setMeta,
  type Certificate,
  type Db,
} from "@/lib/cert/store";
import {
  BUYER_MAX_CHARS,
  CERTIFICATE_AMOUNTS,
  MAX_AMOUNT,
  MIN_AMOUNT,
  checkFreeText,
  checkName,
  checkWish,
  escapeHtml as e,
  formatRub,
  isValidAmount,
  parseAmount,
} from "@/lib/cert/text";
import { dropKeyboard, sendPackage } from "./deliver";
import {
  clearState,
  setState,
  type State,
  type WizardData,
  type WizardStep,
} from "./state";

export type Deps = { db: Db; now: () => Date };
type WizardState = Extract<State, { kind: "wizard" }>;

/**
 * Мастер «Новый сертификат»: восемь коротких шагов, почти всё кнопками,
 * потом превью картинки и «Выпустить». Любое поле можно поправить прямо из
 * превью — после правки мастер возвращается к превью, а не идёт по шагам.
 */

const ORDER: WizardStep[] = [
  "design",
  "amount",
  "showAmount",
  "recipient",
  "sender",
  "wish",
  "buyer",
  "when",
  "preview",
];
const STEPS_TOTAL = ORDER.length - 1;

function stepNumber(step: WizardStep): number {
  const base =
    step === "amountCustom" ? "amount" : step === "whenCustom" ? "when" : step;
  return ORDER.indexOf(base) + 1;
}

function nextStep(step: WizardStep): WizardStep {
  if (step === "amountCustom") return "showAmount";
  if (step === "whenCustom") return "preview";
  return ORDER[ORDER.indexOf(step) + 1] ?? "preview";
}

function prevStep(step: WizardStep): WizardStep | null {
  if (step === "amountCustom") return "amount";
  if (step === "whenCustom") return "when";
  const i = ORDER.indexOf(step);
  return i > 0 ? (ORDER[i - 1] as WizardStep) : null;
}

function navRow(kb: InlineKeyboard, state: WizardState): InlineKeyboard {
  if (state.back) return kb.row().text("Оставить как было", "w:p");
  const row = kb.row();
  if (prevStep(state.step)) row.text("← Назад", "w:back");
  return row.text("Отменить", "w:x");
}

function head(state: WizardState, title: string): string {
  return state.back
    ? `<b>${title}</b>`
    : `Шаг ${stepNumber(state.step)} из ${STEPS_TOTAL}. <b>${title}</b>`;
}

/** Сетка дизайнов: файл отрисовываем один раз, дальше шлём по file_id. */
async function sendDesignGrid(
  ctx: Context,
  deps: Deps,
  caption: string,
  keyboard: InlineKeyboard,
) {
  const key = `design-grid:${DESIGNS.map((d) => d.id).join(",")}`;
  const cached = getMeta(deps.db, key);
  if (cached) {
    try {
      return await ctx.replyWithPhoto(cached, {
        caption,
        parse_mode: "HTML",
        reply_markup: keyboard,
      });
    } catch {
      // file_id устарел — отрисуем заново
    }
  }
  const msg = await ctx.replyWithPhoto(
    new InputFile(await renderDesignGrid(), "designs.jpg"),
    { caption, parse_mode: "HTML", reply_markup: keyboard },
  );
  const fileId = msg.photo.at(-1)?.file_id;
  if (fileId) setMeta(deps.db, key, fileId);
  return msg;
}

export function designKeyboard(prefix: string): InlineKeyboard {
  const kb = new InlineKeyboard();
  DESIGNS.forEach((d, i) => {
    if (i > 0 && i % 3 === 0) kb.row();
    kb.text(`${i + 1}. ${d.name}`, `${prefix}${d.id}`);
  });
  return kb;
}

export { sendDesignGrid };

function expiresPreview(deps: Deps): string {
  return addMonths(mskDate(deps.now()), VALIDITY_MONTHS);
}

function summary(data: WizardData, deps: Deps): string {
  const design = data.design ? findDesign(data.design) : undefined;
  return [
    `🎨 Дизайн: ${design?.name ?? "—"}`,
    `💳 Сумма: ${data.nominal ? `<b>${formatRub(data.nominal)} ₽</b>` : "—"} · на картинке: ${data.showAmount === false ? "нет" : "да"}`,
    `💌 Кому: ${data.recipient ? e(data.recipient) : "—"}`,
    `✍️ От кого: ${data.sender ? e(data.sender) : "—"}`,
    `💬 Пожелание: ${data.wish ? `<i>«${e(data.wish)}»</i>` : "—"}`,
    `👤 Покупатель: ${data.buyer ? e(data.buyer) : "—"}`,
    `📨 Отправка: ${data.deliverAt ? `${formatMoment(data.deliverAt)} по Москве` : "сразу"}`,
    `⏳ Действует до: ${expiresPreview(deps).split("-").reverse().join(".")}`,
  ].join("\n");
}

/** Показать текущий шаг. */
export async function ask(ctx: Context, deps: Deps, state: WizardState) {
  const userId = ctx.from!.id;
  let messageId: number | undefined;
  const send = async (text: string, kb: InlineKeyboard) => {
    const msg = await ctx.reply(text, { parse_mode: "HTML", reply_markup: kb });
    messageId = msg.message_id;
  };

  switch (state.step) {
    case "design": {
      const kb = navRow(designKeyboard("w:d:"), state);
      const msg = await sendDesignGrid(
        ctx,
        deps,
        `${state.back ? "" : "<b>Новый сертификат</b>\n\n"}${head(state, "Дизайн")} — выберите кнопкой.`,
        kb,
      );
      messageId = msg.message_id;
      break;
    }
    case "amount": {
      const kb = new InlineKeyboard();
      CERTIFICATE_AMOUNTS.forEach((a, i) => {
        if (i > 0 && i % 3 === 0) kb.row();
        kb.text(`${formatRub(a)} ₽`, `w:a:${a}`);
      });
      kb.text("Другая", "w:a:other");
      await send(
        `${head(state, "Сумма")}\nВыберите или напишите числом.`,
        navRow(kb, state),
      );
      break;
    }
    case "amountCustom":
      await send(
        `${head(state, "Сумма")}\nНапишите числом — от ${formatRub(MIN_AMOUNT)} до ${formatRub(MAX_AMOUNT)} ₽.`,
        navRow(new InlineKeyboard(), state),
      );
      break;
    case "showAmount":
      await send(
        `${head(state, "Писать сумму на сертификате?")}\nЕсли дарят «без цены» — сумма останется только в базе, на картинке и в подписи её не будет.`,
        navRow(
          new InlineKeyboard()
            .text("Да, писать", "w:s:1")
            .text("Без суммы", "w:s:0"),
          state,
        ),
      );
      break;
    case "recipient":
      await send(
        `${head(state, "Кому")}\nНапишите ровно так, как будет на сертификате: <i>Для Анны</i>, <i>Любимой маме</i>, <i>Анне Петровой</i>. До 40 знаков.\nЭмодзи можно — на открытке они будут как на iPhone 🎄`,
        navRow(new InlineKeyboard().text("Без имени", "w:skip"), state),
      );
      break;
    case "sender":
      await send(
        `${head(state, "От кого")}\nНапример: <i>от Максима</i>, <i>С любовью, Максим 🤍</i>, <i>от коллег</i>.`,
        navRow(new InlineKeyboard().text("Без подписи", "w:skip"), state),
      );
      break;
    case "wish":
      await send(
        `${head(state, "Пожелание")}\nДо 15 слов — оно будет на картинке курсивом. Можно вставить текст клиента как есть, с эмодзи ✨`,
        navRow(new InlineKeyboard().text("Без пожелания", "w:skip"), state),
      );
      break;
    case "buyer":
      await send(
        `${head(state, "Покупатель")}\nИмя и контакт одним сообщением: <i>Мария, +7 999 123-45-67</i> или <i>Мария @maria</i>. На сертификат не попадёт — только в базу.`,
        navRow(new InlineKeyboard(), state),
      );
      break;
    case "when":
      await send(
        `${head(state, "Когда отправить получателю?")}`,
        navRow(
          new InlineKeyboard()
            .text("Сразу", "w:now")
            .text("Ко времени", "w:later"),
          state,
        ),
      );
      break;
    case "whenCustom":
      await send(
        `${head(state, "Дата и время отправки")}\nПо Москве, например: <i>31.12 18:00</i>, <i>завтра 10:00</i>. В это время я пришлю готовый сертификат — останется переслать.`,
        navRow(new InlineKeyboard().text("Лучше сразу", "w:now"), state),
      );
      break;
    case "preview": {
      const data = state.data;
      await ctx.replyWithChatAction("upload_photo");
      // Тем же видом, что получит клиент: «карточкой» на белом.
      const image = await renderCardPhoto(
        await renderCertificate({
          design: data.design!,
          amount: data.showAmount === false ? null : data.nominal!,
          recipient: data.recipient ?? null,
          sender: data.sender ?? null,
          wish: data.wish ?? null,
          code: null,
          expiresOn: expiresPreview(deps),
          preview: true,
        }),
      );
      const kb = new InlineKeyboard()
        .text("✅ Выпустить", "w:ok")
        .row()
        .text("Дизайн", "w:e:design")
        .text("Сумма", "w:e:amount")
        .text(
          data.showAmount === false ? "Сумма: скрыта" : "Сумма: видна",
          "w:e:showAmount",
        )
        .row()
        .text("Кому", "w:e:recipient")
        .text("От кого", "w:e:sender")
        .text("Пожелание", "w:e:wish")
        .row()
        .text("Покупатель", "w:e:buyer")
        .text("Когда", "w:e:when")
        .row()
        .text("Отменить", "w:x");
      const msg = await ctx.replyWithPhoto(
        new InputFile(image, "preview.jpg"),
        {
          caption: `👀 <b>Проверьте перед выпуском</b>\n\n${summary(data, deps)}\n\n<i>Номер появится после выпуска.</i>`,
          parse_mode: "HTML",
          reply_markup: kb,
        },
      );
      messageId = msg.message_id;
      break;
    }
  }
  setState(deps.db, userId, { ...state, promptId: messageId });
}

/** Начать мастер; если есть недописанный — спросить, продолжить ли. */
export async function startWizard(
  ctx: Context,
  deps: Deps,
  current: State | null,
) {
  if (current?.kind === "wizard" && current.step !== "design") {
    await ctx.reply(
      "Есть недописанный сертификат. Продолжить его или начать заново?",
      {
        reply_markup: new InlineKeyboard()
          .text("Продолжить", "w:cont")
          .text("Начать заново", "w:new"),
      },
    );
    return;
  }
  await ask(ctx, deps, { kind: "wizard", step: "design", data: {} });
}

async function advance(ctx: Context, deps: Deps, state: WizardState) {
  await dropKeyboard(ctx.api, ctx.chat!.id, state.promptId);
  const step = state.back ? "preview" : nextStep(state.step);
  await ask(ctx, deps, {
    ...state,
    step,
    back: step === "preview" ? false : state.back,
    promptId: undefined,
  });
}

/** Текст, присланный во время мастера. */
export async function wizardText(
  ctx: Context,
  deps: Deps,
  state: WizardState,
  text: string,
) {
  const data = { ...state.data };
  const fail = (message: string) => ctx.reply(message);

  switch (state.step) {
    case "design": {
      const n = Number(text.trim());
      const design =
        Number.isInteger(n) && n >= 1 && n <= DESIGNS.length
          ? DESIGNS[n - 1]
          : DESIGNS.find(
              (d) => d.name.toLowerCase() === text.trim().toLowerCase(),
            );
      if (!design)
        return fail(
          "Выберите дизайн кнопкой под картинкой или напишите его номер.",
        );
      data.design = design.id;
      break;
    }
    case "amount":
    case "amountCustom": {
      const amount = parseAmount(text);
      if (!isValidAmount(amount))
        return fail(
          `Не понял сумму. Напишите число от ${formatRub(MIN_AMOUNT)} до ${formatRub(MAX_AMOUNT)}, например 15000.`,
        );
      data.nominal = amount;
      break;
    }
    case "recipient":
    case "sender": {
      const check = checkName(text);
      if (!check.ok) return fail(check.error);
      data[state.step] = check.value;
      break;
    }
    case "wish": {
      const check = checkWish(text);
      if (!check.ok) return fail(check.error);
      data.wish = check.value;
      break;
    }
    case "buyer": {
      const check = checkFreeText(text, BUYER_MAX_CHARS);
      if (!check.ok) return fail(check.error);
      data.buyer = check.value;
      break;
    }
    case "when":
    case "whenCustom": {
      const now = deps.now();
      const at = parseMskDateTime(text, now);
      if (!at)
        return fail(
          "Не понял дату. Напишите так: 31.12 18:00 или завтра 10:00 (время московское).",
        );
      if (at.getTime() <= now.getTime() + 60_000)
        return fail(
          "Это время уже прошло. Напишите будущее — или нажмите «Лучше сразу».",
        );
      if (at.getTime() > now.getTime() + 180 * 86_400_000)
        return fail("Слишком далеко — не больше чем на полгода вперёд.");
      data.deliverAt = at.toISOString();
      break;
    }
    case "showAmount":
      return fail("Выберите кнопкой: писать сумму или нет.");
    case "preview":
      return fail(
        "Нажмите «Выпустить» или поправьте поле кнопками под картинкой.",
      );
  }
  // На шаге «сумма» ввели число руками — шаг «другая сумма» уже не нужен.
  const step =
    state.step === "amount"
      ? "amountCustom"
      : state.step === "when"
        ? "whenCustom"
        : state.step;
  await advance(ctx, deps, { ...state, step, data });
}

/** Нажатие кнопки мастера: data = «w:…». */
export async function wizardCallback(
  ctx: Context,
  deps: Deps,
  state: State | null,
  data: string,
) {
  const userId = ctx.from!.id;
  const [, action, arg] = data.split(":");

  if (action === "new") {
    await ctx.answerCallbackQuery();
    await dropKeyboard(
      ctx.api,
      ctx.chat!.id,
      ctx.callbackQuery?.message?.message_id,
    );
    return ask(ctx, deps, { kind: "wizard", step: "design", data: {} });
  }
  if (state?.kind !== "wizard") {
    await ctx.answerCallbackQuery({ text: "Этот черновик уже закрыт." });
    await dropKeyboard(
      ctx.api,
      ctx.chat!.id,
      ctx.callbackQuery?.message?.message_id,
    );
    return;
  }
  if (action === "cont") {
    await ctx.answerCallbackQuery();
    await dropKeyboard(
      ctx.api,
      ctx.chat!.id,
      ctx.callbackQuery?.message?.message_id,
    );
    return ask(ctx, deps, state);
  }
  // Кнопки со старых сообщений: нажать можно только кнопки текущего шага.
  const messageId = ctx.callbackQuery?.message?.message_id;
  if (state.promptId && messageId !== state.promptId) {
    await ctx.answerCallbackQuery({
      text: "Это старое сообщение — ответьте на последнее.",
    });
    return;
  }
  await ctx.answerCallbackQuery();

  if (action === "x") {
    clearState(deps.db, userId);
    await dropKeyboard(ctx.api, ctx.chat!.id, messageId);
    await ctx.reply("Черновик удалён.");
    return;
  }
  if (action === "back") {
    const prev = prevStep(state.step);
    if (!prev) return;
    await dropKeyboard(ctx.api, ctx.chat!.id, messageId);
    return ask(ctx, deps, { ...state, step: prev, promptId: undefined });
  }
  if (action === "p") {
    await dropKeyboard(ctx.api, ctx.chat!.id, messageId);
    return ask(ctx, deps, {
      ...state,
      step: "preview",
      back: false,
      promptId: undefined,
    });
  }

  const d = { ...state.data };
  switch (action) {
    case "d": {
      if (state.step !== "design" || !arg || !findDesign(arg)) return;
      d.design = arg;
      return advance(ctx, deps, { ...state, data: d });
    }
    case "a": {
      if (state.step !== "amount" || !arg) return;
      if (arg === "other") {
        await dropKeyboard(ctx.api, ctx.chat!.id, messageId);
        return ask(ctx, deps, {
          ...state,
          step: "amountCustom",
          promptId: undefined,
        });
      }
      const amount = Number(arg);
      if (!isValidAmount(amount)) return;
      d.nominal = amount;
      return advance(ctx, deps, { ...state, step: "amountCustom", data: d });
    }
    case "s": {
      if (state.step !== "showAmount") return;
      d.showAmount = arg === "1";
      return advance(ctx, deps, { ...state, data: d });
    }
    case "skip": {
      if (
        state.step !== "recipient" &&
        state.step !== "sender" &&
        state.step !== "wish"
      )
        return;
      d[state.step] = null;
      return advance(ctx, deps, { ...state, data: d });
    }
    case "now": {
      if (state.step !== "when" && state.step !== "whenCustom") return;
      d.deliverAt = null;
      return advance(ctx, deps, { ...state, step: "whenCustom", data: d });
    }
    case "later": {
      if (state.step !== "when") return;
      await dropKeyboard(ctx.api, ctx.chat!.id, messageId);
      return ask(ctx, deps, {
        ...state,
        step: "whenCustom",
        promptId: undefined,
      });
    }
    case "e": {
      if (state.step !== "preview" || !arg) return;
      await dropKeyboard(ctx.api, ctx.chat!.id, messageId);
      if (arg === "showAmount") {
        d.showAmount = d.showAmount === false;
        return ask(ctx, deps, { ...state, data: d, promptId: undefined });
      }
      const step = arg as WizardStep;
      if (!ORDER.includes(step)) return;
      return ask(ctx, deps, {
        ...state,
        step,
        back: true,
        promptId: undefined,
      });
    }
    case "ok": {
      if (state.step !== "preview") return;
      return issue(ctx, deps, state);
    }
  }
}

async function issue(ctx: Context, deps: Deps, state: WizardState) {
  const d = state.data;
  if (!d.design || !d.nominal || !d.buyer)
    throw new CertError(
      "Не хватает данных — пройдите шаги заново: «Новый сертификат».",
    );
  const userId = ctx.from!.id;
  await dropKeyboard(ctx.api, ctx.chat!.id, state.promptId);
  const now = deps.now();
  const cert: Certificate = createCertificate(
    deps.db,
    {
      design: d.design,
      nominal: d.nominal,
      showAmount: d.showAmount !== false,
      recipient: d.recipient ?? null,
      sender: d.sender ?? null,
      wish: d.wish ?? null,
      buyer: d.buyer,
      deliverAt: d.deliverAt ?? null,
      createdBy: userId,
    },
    now,
  );
  clearState(deps.db, userId);
  await ctx.replyWithChatAction("upload_photo");

  if (cert.deliverAt && new Date(cert.deliverAt).getTime() > now.getTime()) {
    await ctx.reply(
      `✅ Сертификат <code>${cert.code}</code> выпущен и записан в базу.\n\n🕓 <b>${formatMoment(cert.deliverAt)}</b> по Москве пришлю его сюда готовым — останется переслать получателю.`,
      {
        parse_mode: "HTML",
        reply_markup: new InlineKeyboard()
          .text("Карточка", `c:${cert.id}:o`)
          .text("Прислать сейчас", `c:${cert.id}:s`),
      },
    );
    return;
  }
  await ctx.reply(
    `✅ Сертификат <code>${cert.code}</code> выпущен и записан в базу.`,
    {
      parse_mode: "HTML",
    },
  );
  await sendPackage(ctx.api, ctx.chat!.id, cert);
  if (cert.deliverAt) markDelivered(deps.db, cert.id, now);
}
