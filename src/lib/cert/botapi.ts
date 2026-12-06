import { botToken } from "./config";
import { certificateImage, certificatePhoto } from "./image";
import { PACKAGE_DOC_CAPTION, PACKAGE_HINT, clientCaption } from "./messages";
import type { Certificate } from "./store";

/**
 * Bot API для сайта (мини-приложение): кнопка «Отправить в чат» шлёт
 * готовый сертификат в чат с ботом — тот же набор, что присылает сам бот.
 * Без grammY: сайту нужны три метода, хватает fetch.
 */

type Params = Record<string, string | number | boolean | object | undefined>;

async function call(
  method: string,
  params: Params,
  file?: { field: string; data: Buffer; name: string },
): Promise<unknown> {
  const url = `https://api.telegram.org/bot${botToken()}/${method}`;
  let body: BodyInit;
  const headers: Record<string, string> = {};
  if (file) {
    const form = new FormData();
    for (const [k, v] of Object.entries(params))
      if (v !== undefined)
        form.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
    form.append(
      file.field,
      new Blob([new Uint8Array(file.data)], { type: "image/jpeg" }),
      file.name,
    );
    body = form;
  } else {
    body = JSON.stringify(params);
    headers["content-type"] = "application/json";
  }
  const res = await fetch(url, {
    method: "POST",
    body,
    headers,
    signal: AbortSignal.timeout(30_000),
  });
  const json = (await res.json()) as {
    ok: boolean;
    result?: unknown;
    description?: string;
  };
  // Описание ошибки — от Telegram; токена в нём нет.
  if (!json.ok)
    throw new Error(`Telegram ${method}: ${json.description ?? res.status}`);
  return json.result;
}

export async function sendPackageFromWeb(chatId: number, cert: Certificate) {
  const photo = await certificatePhoto(cert);
  const image = await certificateImage(cert);
  await call(
    "sendPhoto",
    { chat_id: chatId, caption: clientCaption(cert), parse_mode: "HTML" },
    { field: "photo", data: photo, name: `${cert.code}.jpg` },
  );
  await call(
    "sendDocument",
    { chat_id: chatId, caption: PACKAGE_DOC_CAPTION },
    {
      field: "document",
      data: image,
      name: `Сертификат lina H. ${cert.code}.jpg`,
    },
  );
  await call("sendMessage", {
    chat_id: chatId,
    text: PACKAGE_HINT,
    parse_mode: "HTML",
    reply_markup: {
      inline_keyboard: [
        [{ text: `Карточка ${cert.code}`, callback_data: `c:${cert.id}:o` }],
      ],
    },
  });
}

let usernameCache: string | null = null;

/** Имя бота — для ссылки «Исправить в боте». */
export async function botUsername(): Promise<string | null> {
  if (usernameCache) return usernameCache;
  try {
    const me = (await call("getMe", {})) as { username?: string };
    usernameCache = me.username ?? null;
  } catch {
    return null;
  }
  return usernameCache;
}
