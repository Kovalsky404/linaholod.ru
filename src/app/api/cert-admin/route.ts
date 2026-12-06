import { NextResponse, type NextRequest } from "next/server";
import { botUsername, sendPackageFromWeb } from "@/lib/cert/botapi";
import { botToken, isAdmin, publicUrl } from "@/lib/cert/config";
import { toDto, toOpDto } from "@/lib/cert/dto";
import {
  CertError,
  cancel,
  extend,
  getById,
  getDb,
  listAll,
  markDelivered,
  operationsOf,
  redeem,
  restore,
  reverseRedemption,
  stats,
} from "@/lib/cert/store";
import { NOTE_MAX_CHARS } from "@/lib/cert/text";
import { validateInitData } from "@/lib/cert/tma";

/**
 * API мини-приложения «Таблица сертификатов». Один POST, действие — в теле.
 * Вход — заголовок `Authorization: tma <initData>`: подпись Telegram
 * проверяется токеном бота, а ID — по списку CERT_ADMIN_IDS. Без них — 401.
 *
 * Все изменения идут через те же функции, что и в боте, — правила
 * (нельзя списать больше остатка и т. п.) одни.
 */

export const dynamic = "force-dynamic";

type Body = {
  action?: string;
  id?: number;
  amount?: number;
  note?: string;
  months?: number;
  reason?: string;
  operationId?: number;
};

function detail(id: number) {
  const db = getDb();
  const cert = getById(db, id);
  if (!cert) throw new CertError("Сертификат не найден.");
  return {
    cert: toDto(cert),
    ops: operationsOf(db, id)
      .map((op) => toOpDto(op, Boolean(cert.cancelledAt)))
      .reverse(),
  };
}

const text = (v: unknown, max: number) =>
  typeof v === "string" && v.trim()
    ? v.trim().replace(/\s+/g, " ").slice(0, max)
    : null;

export async function POST(request: NextRequest) {
  let token: string;
  try {
    token = botToken();
  } catch {
    return NextResponse.json(
      { error: "Сертификаты на сервере не настроены." },
      { status: 503 },
    );
  }
  const auth = request.headers.get("authorization") ?? "";
  const user = auth.startsWith("tma ")
    ? validateInitData(auth.slice(4), token)
    : null;
  if (!user || !isAdmin(user.id))
    return NextResponse.json(
      { error: "Нет доступа. Откройте таблицу из бота." },
      { status: 401 },
    );

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Неверный запрос." }, { status: 400 });
  }

  const db = getDb();
  const id = Number(body.id);
  try {
    switch (body.action) {
      case "list":
        return NextResponse.json({
          certs: listAll(db).map((c) => toDto(c)),
          stats: stats(db),
          bot: await botUsername(),
          site: publicUrl(),
        });
      case "get":
        return NextResponse.json(detail(id));
      case "redeem":
        redeem(
          db,
          id,
          Number(body.amount),
          text(body.note, NOTE_MAX_CHARS),
          user.id,
        );
        return NextResponse.json(detail(id));
      case "reverse": {
        const cert = reverseRedemption(db, Number(body.operationId), user.id);
        return NextResponse.json(detail(cert.id));
      }
      case "extend":
        extend(db, id, Number(body.months), user.id);
        return NextResponse.json(detail(id));
      case "cancel":
        cancel(db, id, text(body.reason, NOTE_MAX_CHARS), user.id);
        return NextResponse.json(detail(id));
      case "restore":
        restore(db, id, user.id);
        return NextResponse.json(detail(id));
      case "send": {
        const cert = getById(db, id);
        if (!cert) throw new CertError("Сертификат не найден.");
        await sendPackageFromWeb(user.id, cert);
        if (cert.deliverAt && !cert.deliveredAt) markDelivered(db, id);
        return NextResponse.json(detail(id));
      }
      default:
        return NextResponse.json(
          { error: "Неизвестное действие." },
          { status: 400 },
        );
    }
  } catch (error) {
    if (error instanceof CertError)
      return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[cert-admin]", body.action, error);
    return NextResponse.json(
      { error: "Ошибка на сервере. Попробуйте ещё раз." },
      { status: 500 },
    );
  }
}
