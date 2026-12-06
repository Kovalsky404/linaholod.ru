/**
 * Дизайны подарочных сертификатов — единый список для сайта, бота и
 * отрисовки именной картинки. Без импортов картинок: модуль грузится и в
 * Next, и в боте (обычный Node), где `import x from "./a.jpg"` не работает.
 * Картинки к id привязывает `src/lib/certificates.ts` (только для сайта).
 *
 * Макеты 1536×1024 (3:2), «LINA H. · Подарочный сертификат» уже на кадре,
 * по центру. Именной текст ложится НИЖЕ этой надписи — `textTop` отмерен по
 * каждому кадру отдельно: у новогодних надпись крупнее и стоит ниже.
 */

export type CertificateDesignMeta = {
  id: string;
  /** Короткое имя — в подписи, в боте и в сообщении менеджеру. */
  name: string;
  /** Что на кадре — для alt. */
  alt: string;
  /** Файл в src/assets/certificates. */
  file: string;
  /** Цвет именного текста: под цвет надписи, уже стоящей на кадре. */
  ink: string;
  /** Светлый текст на тёмном кадре или тёмный на светлом — от этого зависит подложка. */
  tone: "light" | "dark";
  /** Верх именного блока, px от верха кадра 1536×1024. */
  textTop: number;
  /** Сила мягкой подложки под текстом, 0…1: на пёстром кадре больше. */
  scrim: number;
  /** Новогодний (для подписи в боте). */
  festive?: boolean;
};

export const DESIGNS: readonly CertificateDesignMeta[] = [
  {
    id: "sky",
    name: "Небо",
    alt: "Голубая рубашка и нить жемчуга",
    file: "sky.jpg",
    ink: "#2b3138",
    tone: "dark",
    textTop: 606,
    scrim: 0.45,
  },
  {
    id: "powder",
    name: "Пудра",
    alt: "Пудрово-розовая рубашка с перламутровой пуговицей",
    file: "powder.jpg",
    ink: "#3b2b2d",
    tone: "dark",
    textTop: 610,
    scrim: 0.45,
  },
  {
    id: "sea",
    name: "Море",
    alt: "Светлый камень у моря и оливковый шёлк",
    file: "sea.jpg",
    ink: "#2f2f2a",
    tone: "dark",
    textTop: 592,
    scrim: 0.75,
  },
  {
    id: "forest",
    name: "Лес",
    alt: "Кожаная сумка на мху в еловом лесу",
    file: "forest.jpg",
    ink: "#efebe3",
    tone: "light",
    textTop: 572,
    scrim: 0.55,
  },
  {
    id: "graphite",
    name: "Графит",
    alt: "Графитовый трикотаж и кожаный ремень",
    file: "graphite.jpg",
    ink: "#ebe7e1",
    tone: "light",
    textTop: 590,
    scrim: 0.45,
  },
  // Новогодние
  {
    id: "disco",
    name: "Диско",
    alt: "Розовый атлас, зеркальный и стеклянные ёлочные шары",
    file: "disco.jpg",
    ink: "#4f1430",
    tone: "dark",
    textTop: 640,
    scrim: 0.5,
    festive: true,
  },
  {
    id: "ribbon",
    name: "Бант",
    alt: "Алая атласная лента с бантом и красные ёлочные шары",
    file: "ribbon.jpg",
    ink: "#fbf4ee",
    tone: "light",
    textTop: 628,
    scrim: 0.5,
    festive: true,
  },
  {
    id: "champagne",
    name: "Шампанское",
    alt: "Бокал шампанского, золотой атлас и огни гирлянды",
    file: "champagne.jpg",
    ink: "#f8f0e3",
    tone: "light",
    textTop: 604,
    scrim: 0.7,
    festive: true,
  },
  {
    id: "tree",
    name: "Ёлка",
    alt: "Еловые ветви с гирляндой, стеклянными шарами и бордовой лентой",
    file: "tree.jpg",
    ink: "#f8f1e6",
    tone: "light",
    textTop: 630,
    scrim: 0.55,
    festive: true,
  },
] as const;

export function findDesign(id: string): CertificateDesignMeta | undefined {
  return DESIGNS.find((d) => d.id === id);
}

/** Дизайн по id; неизвестный id (удалили дизайн) — первый, чтобы старый сертификат не ломался. */
export function designOrDefault(id: string): CertificateDesignMeta {
  return findDesign(id) ?? (DESIGNS[0] as CertificateDesignMeta);
}
