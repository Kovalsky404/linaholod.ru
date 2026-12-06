import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Проверка входа в мини-приложение (core.telegram.org/bots/webapps,
 * «Validating data received via the Mini App»).
 *
 * Telegram передаёт странице строку initData и подписывает её ключом,
 * выведенным из токена бота: secret = HMAC_SHA256(key="WebAppData", token),
 * hash = hex(HMAC_SHA256(key=secret, data-check-string)), где
 * data-check-string — все поля, кроме hash, по алфавиту, «key=value» через \n.
 * Подделать её без токена нельзя, поэтому пароль таблице не нужен.
 */

export type TmaUser = { id: number; firstName?: string };

/** Сутки: таблицу могут держать открытой долго. */
export const INIT_DATA_MAX_AGE_S = 24 * 60 * 60;

export function validateInitData(
  initData: string,
  botToken: string,
  now: number = Date.now(),
  maxAgeS: number = INIT_DATA_MAX_AGE_S,
): TmaUser | null {
  if (!initData) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return null;
  params.delete("hash");

  const dataCheckString = [...params.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const expected = createHmac("sha256", secret)
    .update(dataCheckString)
    .digest();
  const given = Buffer.from(hash, "hex");
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return null;

  const authDate = Number(params.get("auth_date"));
  if (!Number.isFinite(authDate) || now / 1000 - authDate > maxAgeS)
    return null;

  try {
    const user = JSON.parse(params.get("user") ?? "null") as {
      id?: unknown;
      first_name?: unknown;
    } | null;
    if (!user || typeof user.id !== "number") return null;
    return {
      id: user.id,
      firstName:
        typeof user.first_name === "string" ? user.first_name : undefined,
    };
  } catch {
    return null;
  }
}

/** Подписать initData — только для тестов. */
export function signInitData(
  fields: Record<string, string>,
  botToken: string,
): string {
  const dataCheckString = Object.entries(fields)
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const hash = createHmac("sha256", secret)
    .update(dataCheckString)
    .digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}
