import { InlineKeyboard, InputFile, type Api } from "grammy";
import { certificateImage, certificatePhoto } from "@/lib/cert/image";
import {
  PACKAGE_DOC_CAPTION,
  PACKAGE_HINT,
  clientCaption,
} from "@/lib/cert/messages";
import type { Certificate } from "@/lib/cert/store";

/**
 * Готовый сертификат в чат Лины: открытка «карточкой» с подписью (её она
 * пересылает клиенту), открытка файлом без сжатия (для печати) и подсказка.
 *
 * Сам бот клиенту написать не может: Telegram не даёт боту начинать
 * переписку с человеком, который его не запускал. Поэтому — пересылка.
 */
export async function sendPackage(
  api: Api,
  chatId: number,
  cert: Certificate,
  header?: string,
): Promise<void> {
  const photo = await certificatePhoto(cert);
  const image = await certificateImage(cert);
  if (header) await api.sendMessage(chatId, header, { parse_mode: "HTML" });
  await api.sendPhoto(chatId, new InputFile(photo, `${cert.code}.jpg`), {
    caption: clientCaption(cert),
    parse_mode: "HTML",
  });
  await api.sendDocument(
    chatId,
    new InputFile(image, `Сертификат lina H. ${cert.code}.jpg`),
    { caption: PACKAGE_DOC_CAPTION },
  );
  await api.sendMessage(chatId, PACKAGE_HINT, {
    parse_mode: "HTML",
    reply_markup: new InlineKeyboard().text(
      `Карточка ${cert.code}`,
      `c:${cert.id}:o`,
    ),
  });
}

/** Снять кнопки со старого сообщения. Ошибки не важны: сообщение могли удалить. */
export async function dropKeyboard(
  api: Api,
  chatId: number,
  messageId: number | undefined,
): Promise<void> {
  if (!messageId) return;
  try {
    await api.editMessageReplyMarkup(chatId, messageId, {
      reply_markup: { inline_keyboard: [] },
    });
  } catch {
    // уже без кнопок или удалено
  }
}
