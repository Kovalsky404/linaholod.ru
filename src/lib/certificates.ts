import type { StaticImageData } from "next/image";
import sky from "@/assets/certificates/sky.jpg";
import powder from "@/assets/certificates/powder.jpg";
import sea from "@/assets/certificates/sea.jpg";
import forest from "@/assets/certificates/forest.jpg";
import graphite from "@/assets/certificates/graphite.jpg";
import disco from "@/assets/certificates/disco.jpg";
import ribbon from "@/assets/certificates/ribbon.jpg";
import champagne from "@/assets/certificates/champagne.jpg";
import tree from "@/assets/certificates/tree.jpg";
import { DESIGNS } from "@/lib/cert/designs";
import { formatRub } from "@/lib/cert/text";

export {
  CERTIFICATE_AMOUNTS,
  DEFAULT_AMOUNT,
  MAX_AMOUNT,
  MIN_AMOUNT,
  formatRub,
  isValidAmount,
} from "@/lib/cert/text";

/**
 * Подарочные сертификаты на сайте: дизайны с картинками для next/image.
 *
 * Сам список дизайнов (id, имена, порядок, где на кадре писать имя) живёт в
 * `src/lib/cert/designs.ts` — его же читают бот и отрисовка именной
 * картинки. Здесь к каждому id только привязывается импорт картинки.
 * Порядок: основные от светлого к тёмному, следом новогодние.
 */

export type CertificateDesign = {
  id: string;
  /** Короткое имя — в подписи и в сообщении менеджеру. */
  name: string;
  /** Что на кадре — для alt. */
  alt: string;
  /** Импорт картинки. В тестах (Vite) это строка-URL, в Next — объект. */
  image: StaticImageData | string;
};

const IMAGES: Record<string, StaticImageData | string> = {
  sky,
  powder,
  sea,
  forest,
  graphite,
  disco,
  ribbon,
  champagne,
  tree,
};

export const CERTIFICATE_DESIGNS: readonly CertificateDesign[] = DESIGNS.map(
  (d) => {
    const image = IMAGES[d.id];
    if (!image) throw new Error(`Нет картинки для дизайна «${d.id}»`);
    return { id: d.id, name: d.name, alt: d.alt, image };
  },
);

/** Картинка дизайна по id — для миниатюр в мини-приложении. */
export function designImage(id: string): StaticImageData | string | undefined {
  return IMAGES[id];
}

/** Текст, который уйдёт менеджеру: сумма и дизайн — чтобы не переспрашивать. */
export function certificateRequest(amount: number, design: CertificateDesign) {
  return `Здравствуйте! Хочу купить подарочный сертификат lina H. на ${formatRub(amount)} ₽, дизайн «${design.name}».`;
}

export const CERTIFICATE_MAIL_SUBJECT = "Подарочный сертификат lina H.";
