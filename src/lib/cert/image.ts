import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { dataDir } from "./config";
import { artFor } from "./messages";
import { renderCardPhoto, renderCertificate } from "./render";
import type { Certificate } from "./store";

/**
 * Готовые картинки выпущенного сертификата с кешем на диске:
 *   data/images/<код>-v<версия>.jpg       — открытка как есть (печать, страница);
 *   data/images/<код>-v<версия>-card.jpg  — «карточкой» на белом (Telegram).
 * Версия растёт при каждой правке, поэтому старый файл никогда не отдаётся
 * по ошибке; файлы прежних версий удаляются. Кеш общий у бота и сайта —
 * оба работают на одном сервере.
 */
async function cached(
  c: Certificate,
  suffix: string,
  make: () => Promise<Buffer>,
): Promise<Buffer> {
  const dir = join(dataDir(), "images");
  const current = `${c.code}-v${c.version}`;
  const file = join(dir, `${current}${suffix}.jpg`);
  if (existsSync(file)) return readFileSync(file);
  const image = await make();
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, image);
    for (const name of readdirSync(dir))
      if (
        name.startsWith(`${c.code}-v`) &&
        !name.startsWith(`${current}.`) &&
        !name.startsWith(`${current}-`)
      )
        rmSync(join(dir, name), { force: true });
  } catch {
    // Кеш — не обязателен: не записали, значит отрисуем в следующий раз.
  }
  return image;
}

/** Открытка 1536×1024 без полей. */
export function certificateImage(c: Certificate): Promise<Buffer> {
  return cached(c, "", () => renderCertificate(artFor(c)));
}

/** Открытка «карточкой» — то фото, что бот присылает для пересылки. */
export function certificatePhoto(c: Certificate): Promise<Buffer> {
  return cached(c, "-card", async () =>
    renderCardPhoto(await certificateImage(c)),
  );
}
