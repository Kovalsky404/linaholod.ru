import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { InlineKeyboard, type Api } from "grammy";
import { adminIds, dataDir } from "@/lib/cert/config";
import {
  formatDateShort,
  formatMoment,
  mskDate,
  mskHour,
} from "@/lib/cert/dates";
import { escapeHtml as e, formatRub } from "@/lib/cert/text";
import {
  backupTo,
  dueDeliveries,
  expiringToRemind,
  getMeta,
  markDelivered,
  markReminded,
  setMeta,
  type Certificate,
  type Db,
} from "@/lib/cert/store";
import { sendPackage } from "./deliver";

/**
 * Фоновые задачи бота, раз в минуту:
 *  • доставка ко времени — готовый сертификат приходит Лине, она пересылает;
 *  • с 10:00 по Москве, раз в день — напоминание о сертификатах с остатком,
 *    которые истекают в ближайшие 14 дней (повод написать клиенту);
 *  • с 03:00 по Москве, раз в день — копия базы, хранятся последние 30.
 *
 * Сообщения идут тому, кто выпустил сертификат (обычно Лине), а если его ID
 * уже нет в списке — всем, кто есть.
 */

const BACKUPS_KEPT = 30;

function recipients(cert: Certificate): number[] {
  const admins = adminIds();
  return admins.includes(cert.createdBy) ? [cert.createdBy] : admins;
}

export async function tick(api: Api, db: Db, now = new Date()): Promise<void> {
  setMeta(db, "tick_at", now.toISOString());

  for (const cert of dueDeliveries(db, now)) {
    try {
      for (const chatId of recipients(cert))
        await sendPackage(
          api,
          chatId,
          cert,
          `🕓 <b>Пора отправить сертификат ${cert.code}</b>${cert.recipient ? ` — ${e(cert.recipient)}` : ""}. Запланировано на ${formatMoment(cert.deliverAt!)}.`,
        );
      markDelivered(db, cert.id, now);
    } catch (error) {
      // Не отметили — попробуем на следующей минуте.
      console.error(`[scheduler] доставка ${cert.code}:`, error);
    }
  }

  const today = mskDate(now);
  if (mskHour(now) >= 10 && getMeta(db, "reminders_on") !== today) {
    setMeta(db, "reminders_on", today);
    const byChat = new Map<number, Certificate[]>();
    for (const cert of expiringToRemind(db, now))
      for (const chatId of recipients(cert))
        byChat.set(chatId, [...(byChat.get(chatId) ?? []), cert]);
    for (const [chatId, certs] of byChat) {
      try {
        const kb = new InlineKeyboard();
        for (const c of certs.slice(0, 20))
          kb.text(`${c.code} · ${formatRub(c.balance)} ₽`, `c:${c.id}:o`).row();
        await api.sendMessage(
          chatId,
          [
            "⏳ <b>Скоро истекают сертификаты с остатком</b> — можно напомнить клиентам:",
            "",
            ...certs.map(
              (c) =>
                `${c.code}${c.recipient ? ` (${e(c.recipient)})` : ""} — остаток ${formatRub(c.balance)} ₽, до ${formatDateShort(c.expiresOn)}${c.buyer ? `. Покупатель: ${e(c.buyer)}` : ""}`,
            ),
          ].join("\n"),
          { parse_mode: "HTML", reply_markup: kb },
        );
        for (const c of certs) markReminded(db, c.id, now);
      } catch (error) {
        console.error("[scheduler] напоминание:", error);
      }
    }
  }

  if (mskHour(now) >= 3 && getMeta(db, "backup_on") !== today) {
    try {
      const dir = join(dataDir(), "backups");
      backupTo(db, join(dir, `certificates-${today}.db`));
      const old = readdirSync(dir)
        .filter((f) => /^certificates-\d{4}-\d{2}-\d{2}\.db$/.test(f))
        .sort()
        .slice(0, -BACKUPS_KEPT);
      for (const f of old) rmSync(join(dir, f), { force: true });
      setMeta(db, "backup_on", today);
      console.log(`[scheduler] копия базы: certificates-${today}.db`);
    } catch (error) {
      console.error("[scheduler] копия базы:", error);
    }
  }
}
