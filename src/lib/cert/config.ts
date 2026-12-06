import { join } from "node:path";
import { CTA } from "@/lib/site-config";

/**
 * Настройки сертификатов из окружения. На сервере они лежат в
 * /srv/projects/linaholod/certificates.env (chmod 600) и подключены к обеим
 * службам — сайту и боту. В git секретов нет.
 *
 *   CERT_BOT_TOKEN   — токен бота (секрет)
 *   CERT_ADMIN_IDS   — Telegram ID через запятую: кто может работать в боте
 *   CERT_DB_PATH     — файл базы (по умолчанию data/certificates.db в проекте)
 *   CERT_PUBLIC_URL  — адрес сайта для ссылок на страницу сертификата
 */

export function botToken(): string {
  const token = process.env.CERT_BOT_TOKEN?.trim();
  if (!token) throw new Error("Не задан CERT_BOT_TOKEN");
  return token;
}

export function adminIds(): number[] {
  return (process.env.CERT_ADMIN_IDS ?? "")
    .split(/[,\s]+/)
    .map(Number)
    .filter((n) => Number.isSafeInteger(n) && n > 0);
}

export function isAdmin(id: number | undefined): boolean {
  return id !== undefined && adminIds().includes(id);
}

/** Адрес сайта без слэша на конце. */
export function publicUrl(): string {
  return (
    process.env.CERT_PUBLIC_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    "https://linaholod.ru"
  ).replace(/\/$/, "");
}

/** Страница сертификата у получателя. */
export function pageUrl(token: string): string {
  return `${publicUrl()}/c/${token}`;
}

/** Мини-приложение (таблица) для Лины. */
export function adminAppUrl(): string {
  return `${publicUrl()}/cert-admin`;
}

/** Рабочий Telegram стилиста — сюда пишет получатель, чтобы записаться. */
export const CONTACT_URL = CTA.href;

export function contactMessageUrl(code: string): string {
  return `${CONTACT_URL}?text=${encodeURIComponent(
    `Здравствуйте! У меня подарочный сертификат ${code}, хочу записаться.`,
  )}`;
}

/** Папка рядом с базой: копии базы, кеш картинок. */
export function dataDir(): string {
  const db = process.env.CERT_DB_PATH;
  return db ? join(db, "..") : join(process.cwd(), "data");
}
