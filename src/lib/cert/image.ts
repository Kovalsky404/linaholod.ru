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
import { renderCertificate } from "./render";
import type { Certificate } from "./store";

/**
 * Готовая картинка выпущенного сертификата с кешем на диске:
 * data/images/<код>-v<версия>.jpg. Версия растёт при каждой правке, поэтому
 * старый файл никогда не отдаётся по ошибке; прежние версии удаляются.
 * Кеш общий у бота и сайта — оба работают на одном сервере.
 */
export async function certificateImage(c: Certificate): Promise<Buffer> {
  const dir = join(dataDir(), "images");
  const file = join(dir, `${c.code}-v${c.version}.jpg`);
  if (existsSync(file)) return readFileSync(file);
  const image = await renderCertificate(artFor(c));
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, image);
    for (const name of readdirSync(dir))
      if (
        name.startsWith(`${c.code}-v`) &&
        name !== `${c.code}-v${c.version}.jpg`
      )
        rmSync(join(dir, name), { force: true });
  } catch {
    // Кеш — не обязателен: не записали, значит отрисуем в следующий раз.
  }
  return image;
}
