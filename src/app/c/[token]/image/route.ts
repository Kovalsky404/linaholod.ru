import type { NextRequest } from "next/server";
import { certificateImage } from "@/lib/cert/image";
import { getByToken, getDb } from "@/lib/cert/store";

/**
 * Картинка сертификата по секретной ссылке: /c/<token>/image?v=<версия>.
 * С правильной версией — кешируется надолго (после правки версия другая,
 * и адрес меняется сам). ?download=1 — отдать файлом.
 */

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ token: string }> },
) {
  const { token } = await ctx.params;
  const cert = getByToken(getDb(), token);
  if (!cert) return new Response("Не найдено", { status: 404 });

  const image = await certificateImage(cert);
  const params = request.nextUrl.searchParams;
  const versioned = params.get("v") === String(cert.version);
  const headers: Record<string, string> = {
    "content-type": "image/jpeg",
    "cache-control": versioned
      ? "private, max-age=31536000, immutable"
      : "private, no-cache",
    "x-robots-tag": "noindex",
  };
  if (params.get("download"))
    headers["content-disposition"] =
      `attachment; filename="lina-h-${cert.code}.jpg"`;
  return new Response(new Uint8Array(image), { headers });
}
