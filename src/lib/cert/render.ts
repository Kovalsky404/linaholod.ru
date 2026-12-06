import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import satori from "satori";
import sharp from "sharp";
import {
  DESIGNS,
  designOrDefault,
  type CertificateDesignMeta,
} from "./designs";
import { formatDateShort } from "./dates";
import { formatRub } from "./text";

/**
 * Именная картинка сертификата: готовый макет + слой с текстом поверх.
 *
 * Текстовый слой собирает satori (разметка на flex, как HTML) в прозрачный
 * SVG 1536×1024, sharp кладёт его на JPEG макета. Браузер не нужен — на
 * сервере это ~0.3 с и десятки мегабайт, а не Chromium на сотни.
 *
 * Шрифты: Montserrat (сумма, номер — под надпись «LINA H.» на кадре) и
 * Cormorant Garamond курсив (имя, пожелание — «от руки»). Файлы лежат в
 * src/assets/fonts, макеты — в src/assets/certificates; на сервере их
 * кладёт deploy.sh рядом с собранным сайтом.
 */

export const WIDTH = 1536;
export const HEIGHT = 1024;

export type CertificateArt = {
  design: string;
  /** null — сумму на картинке не пишем (переключатель «без суммы»). */
  amount: number | null;
  recipient: string | null;
  sender: string | null;
  wish: string | null;
  /** null — превью до выпуска: номера ещё нет. */
  code: string | null;
  expiresOn: string;
  preview?: boolean;
};

function assetsDir(): string {
  return process.env.CERT_ASSETS_DIR || join(process.cwd(), "src", "assets");
}

type FontEntry = {
  name: string;
  data: Buffer;
  weight: 300 | 400 | 500 | 600;
  style: "normal" | "italic";
};

let fontsCache: FontEntry[] | null = null;
function fonts(): FontEntry[] {
  if (fontsCache) return fontsCache;
  const dir = join(assetsDir(), "fonts");
  const load = (file: string) => readFileSync(join(dir, file));
  fontsCache = [
    {
      name: "Montserrat",
      data: load("montserrat-300.woff"),
      weight: 300,
      style: "normal",
    },
    {
      name: "Montserrat",
      data: load("montserrat-400.woff"),
      weight: 400,
      style: "normal",
    },
    {
      name: "Montserrat",
      data: load("montserrat-500.woff"),
      weight: 500,
      style: "normal",
    },
    {
      name: "Cormorant",
      data: load("cormorant-garamond-500-italic.woff"),
      weight: 500,
      style: "italic",
    },
    {
      name: "Cormorant",
      data: load("cormorant-garamond-600-italic.woff"),
      weight: 600,
      style: "italic",
    },
  ];
  return fontsCache;
}

export function designFile(design: CertificateDesignMeta): string {
  return join(assetsDir(), "certificates", design.file);
}

// ── Эмодзи ──────────────────────────────────────────────────────────────

/**
 * Эмодзи на открытке рисуются картинками из набора Apple — как на iPhone и
 * в Telegram. Источник — npm-пакет emoji-datasource-apple: PNG 64×64, имя
 * файла — коды символа («2764-fe0f.png» — ❤️). На сервер файлы попадают
 * через трассировку Next (next.config.ts) и лежат в node_modules рабочего
 * каталога — оттуда их берут и сайт, и бот.
 *
 * Лицензия: в README пакета сказано, что картинки Apple не лицензированы
 * для коммерческого использования. Чтобы перейти на набор Google
 * (Apache 2.0): поставить emoji-datasource-google и сменить EMOJI_SET здесь
 * и путь в next.config.ts.
 */
const EMOJI_SET = "apple";

function emojiDir(): string {
  return (
    process.env.CERT_EMOJI_DIR ||
    join(
      process.cwd(),
      "node_modules",
      `emoji-datasource-${EMOJI_SET}`,
      "img",
      EMOJI_SET,
      "64",
    )
  );
}

/** Ключ без U+FE0F: «❤» и «❤️» — один и тот же значок. */
const emojiKey = (codes: string[]) =>
  codes.filter((c) => c !== "fe0f").join("-");

let emojiIndex: Map<string, string> | null = null;

/** Путь к картинке эмодзи или null, если такой в наборе нет. */
export function emojiFile(segment: string): string | null {
  const dir = emojiDir();
  if (!emojiIndex) {
    emojiIndex = new Map();
    try {
      for (const name of readdirSync(dir))
        if (name.endsWith(".png"))
          emojiIndex.set(emojiKey(name.slice(0, -4).split("-")), name);
    } catch {
      // Набора нет — эмодзи просто не нарисуются, открытка всё равно выйдет.
    }
  }
  const codes = Array.from(segment, (ch) =>
    ch.codePointAt(0)!.toString(16).padStart(4, "0"),
  );
  const name = emojiIndex.get(emojiKey(codes));
  return name ? join(dir, name) : null;
}

/** Прозрачный пиксель: незнакомый значок лучше пропустить, чем нарисовать квадрат. */
const BLANK_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const emojiUris = new Map<string, string>();

/** satori спрашивает картинку для каждого эмодзи, которого нет в шрифтах. */
async function loadAdditionalAsset(
  code: string,
  segment: string,
): Promise<string | FontEntry[]> {
  if (code !== "emoji") return [];
  let uri = emojiUris.get(segment);
  if (!uri) {
    const file = emojiFile(segment);
    uri = file
      ? `data:image/png;base64,${readFileSync(file).toString("base64")}`
      : BLANK_PNG;
    emojiUris.set(segment, uri);
  }
  return uri;
}

// ── Мини-JSX без React: satori принимает такие объекты как элементы ─────

type Style = Record<string, string | number>;
type Node = { type: string; props: { style?: Style; children?: unknown } };
const h = (type: string, style: Style, children?: unknown): Node => ({
  type,
  props: { style, children },
});

function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * Размеры текста по длине. satori сам переносит строки, но заранее не
 * скажет, сколько их выйдет, поэтому высоту блока оцениваем по ширине
 * знака курсива (~0.42 кегля) и при нехватке места уменьшаем всё разом.
 */
function layout(art: CertificateArt, top: number) {
  const recipientLen = art.recipient?.length ?? 0;
  const wishLen = art.wish?.length ?? 0;
  const sizes = {
    amount: 66,
    recipient: recipientLen > 30 ? 46 : recipientLen > 22 ? 52 : 60,
    wish: wishLen > 100 ? 37 : wishLen > 60 ? 40 : 44,
    sender: 36,
  };
  // Уже, чем кадр: широкая строка залезает на шары и ткань по краям.
  const wishWidth = 800;
  const lines = (len: number, size: number) =>
    Math.max(1, Math.ceil((len * size * 0.42) / wishWidth));

  const height = (k: number) => {
    let total = 0;
    let parts = 0;
    if (art.amount !== null) {
      total += sizes.amount * k * 1.1;
      parts++;
    }
    if (art.recipient) {
      total += sizes.recipient * k * 1.15;
      parts++;
    }
    if (art.wish)
      total += lines(wishLen, sizes.wish * k) * sizes.wish * k * 1.28;
    if (art.wish) parts++;
    if (art.sender) {
      total += sizes.sender * k * 1.2;
      parts++;
    }
    return (
      total +
      Math.max(0, parts - 1) * 22 * k +
      (art.amount !== null && parts > 1 ? 24 * k : 0)
    );
  };

  const footerTop = HEIGHT - 96;
  const available = footerTop - 28 - top;
  let k = 1;
  while (k > 0.62 && height(k) > available) k -= 0.04;
  const scaled = {
    amount: Math.round(sizes.amount * k),
    recipient: Math.round(sizes.recipient * k),
    wish: Math.round(sizes.wish * k),
    sender: Math.round(sizes.sender * k),
    gap: Math.round(22 * k),
  };
  return { sizes: scaled, blockHeight: height(k), wishWidth };
}

function textLayer(art: CertificateArt, design: CertificateDesignMeta): Node {
  const ink = design.ink;
  const light = design.tone === "light";
  // Подложка — противоположного тона: под светлым текстом темнее, под тёмным светлее.
  const scrimBase = light ? "#140f0c" : "#fffaf4";
  const shadow = light
    ? "0px 1px 14px rgba(0, 0, 0, 0.45)"
    : "0px 1px 12px rgba(255, 250, 244, 0.65)";
  const top = design.textTop;
  const { sizes, blockHeight, wishWidth } = layout(art, top);
  const hasPersonal = Boolean(art.recipient || art.wish || art.sender);

  const children: Node[] = [];

  // Мягкая подложка под именным блоком: эллипс без краёв.
  if (art.amount !== null || hasPersonal) {
    const scrimH = blockHeight + 200;
    children.push(
      h("div", {
        position: "absolute",
        left: (WIDTH - 1300) / 2,
        top: top - 110,
        width: 1300,
        height: scrimH,
        backgroundImage: `radial-gradient(closest-side, ${rgba(scrimBase, design.scrim)}, ${rgba(scrimBase, design.scrim * 0.55)} 45%, ${rgba(scrimBase, 0)})`,
      }),
    );
  }
  // И под строкой с номером внизу.
  children.push(
    h("div", {
      position: "absolute",
      left: (WIDTH - 900) / 2,
      top: HEIGHT - 150,
      width: 900,
      height: 130,
      backgroundImage: `radial-gradient(closest-side, ${rgba(scrimBase, design.scrim * 0.9)}, ${rgba(scrimBase, 0)})`,
    }),
  );

  const block: Node[] = [];
  if (art.amount !== null) {
    block.push(
      h(
        "div",
        {
          fontFamily: "Montserrat",
          fontWeight: 300,
          fontSize: sizes.amount,
          letterSpacing: Math.round(sizes.amount * 0.08),
          lineHeight: 1.1,
          textShadow: shadow,
        },
        `${formatRub(art.amount)} ₽`,
      ),
    );
    if (hasPersonal)
      block.push(
        h("div", {
          width: 64,
          height: 2,
          marginTop: sizes.gap,
          marginBottom: sizes.gap,
          backgroundColor: rgba(ink, 0.55),
        }),
      );
  }
  if (art.recipient)
    block.push(
      h(
        "div",
        {
          fontFamily: "Cormorant",
          fontStyle: "italic",
          fontWeight: 600,
          fontSize: sizes.recipient,
          lineHeight: 1.15,
          textShadow: shadow,
        },
        art.recipient,
      ),
    );
  if (art.wish)
    block.push(
      h(
        "div",
        {
          display: "flex",
          justifyContent: "center",
          maxWidth: wishWidth,
          marginTop: art.recipient ? Math.round(sizes.gap * 0.7) : 0,
          fontFamily: "Cormorant",
          fontStyle: "italic",
          fontWeight: 500,
          fontSize: sizes.wish,
          lineHeight: 1.28,
          textAlign: "center",
          textWrap: "balance",
          textShadow: shadow,
        },
        art.wish,
      ),
    );
  if (art.sender)
    block.push(
      h(
        "div",
        {
          marginTop:
            art.recipient || art.wish ? Math.round(sizes.gap * 0.8) : 0,
          fontFamily: "Cormorant",
          fontStyle: "italic",
          fontWeight: 500,
          fontSize: sizes.sender,
          lineHeight: 1.2,
          textShadow: shadow,
        },
        art.sender,
      ),
    );

  if (block.length)
    children.push(
      h(
        "div",
        {
          position: "absolute",
          left: 0,
          top,
          width: WIDTH,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          color: ink,
        },
        block,
      ),
    );

  const code = art.code ?? "LH-•••••";
  children.push(
    h(
      "div",
      {
        position: "absolute",
        left: 0,
        top: HEIGHT - 96,
        width: WIDTH,
        display: "flex",
        justifyContent: "center",
        fontFamily: "Montserrat",
        fontWeight: 400,
        fontSize: 18,
        letterSpacing: 4,
        color: rgba(ink, 0.9),
        textShadow: shadow,
      },
      `${code}   ·   ДЕЙСТВУЕТ ДО ${formatDateShort(art.expiresOn)}`,
    ),
  );

  if (art.preview)
    children.push(
      h(
        "div",
        {
          position: "absolute",
          left: (WIDTH - 360) / 2,
          top: 34,
          width: 360,
          height: 44,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 22,
          backgroundColor: "rgba(20, 15, 12, 0.72)",
          color: "#ffffff",
          fontFamily: "Montserrat",
          fontWeight: 500,
          fontSize: 16,
          letterSpacing: 4,
        },
        "ПРЕДПРОСМОТР",
      ),
    );

  return h(
    "div",
    { display: "flex", width: WIDTH, height: HEIGHT, position: "relative" },
    children,
  );
}

/** Картинка сертификата, JPEG 1536×1024. */
export async function renderCertificate(art: CertificateArt): Promise<Buffer> {
  const design = designOrDefault(art.design);
  const svg = await satori(textLayer(art, design) as never, {
    width: WIDTH,
    height: HEIGHT,
    fonts: fonts(),
    loadAdditionalAsset,
  });
  return sharp(designFile(design))
    .resize(WIDTH, HEIGHT, { fit: "cover" })
    .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
    .jpeg({ quality: 92, chromaSubsampling: "4:4:4" })
    .toBuffer();
}

/**
 * Поля и скругление «карточки» — по образцу владельца: открытка занимает
 * ~81% ширины кадра, углы ~3% ширины, тень ровная со всех сторон.
 */
const CARD_PAD_X = 176;
const CARD_PAD_Y = 154;
const CARD_RADIUS = 46;
const CARD_SHADOW_BLUR = 17;
const CARD_SHADOW_OPACITY = 0.62;

/**
 * Открытка «карточкой» для Telegram: со скруглёнными углами и мягкой тенью
 * на белом поле. Так её присылает бот. Файл для печати и страница
 * сертификата остаются без полей.
 */
export async function renderCardPhoto(certificate: Buffer): Promise<Buffer> {
  const width = WIDTH + 2 * CARD_PAD_X;
  const height = HEIGHT + 2 * CARD_PAD_Y;
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}"><rect width="${WIDTH}" height="${HEIGHT}" rx="${CARD_RADIUS}" ry="${CARD_RADIUS}" fill="#fff"/></svg>`,
  );
  const card = await sharp(certificate)
    .ensureAlpha()
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
  const shadow = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${CARD_SHADOW_BLUR}"/></filter><rect x="${CARD_PAD_X}" y="${CARD_PAD_Y}" width="${WIDTH}" height="${HEIGHT}" rx="${CARD_RADIUS}" ry="${CARD_RADIUS}" fill="#000" fill-opacity="${CARD_SHADOW_OPACITY}" filter="url(#s)"/></svg>`,
  );
  return sharp({
    create: { width, height, channels: 3, background: "#ffffff" },
  })
    .composite([
      { input: shadow, top: 0, left: 0 },
      { input: card, top: CARD_PAD_Y, left: CARD_PAD_X },
    ])
    .jpeg({ quality: 92, chromaSubsampling: "4:4:4" })
    .toBuffer();
}

/**
 * Все дизайны сеткой 3×3 с подписями — для выбора в боте. Порядок клеток
 * совпадает с порядком кнопок под картинкой.
 */
export async function renderDesignGrid(): Promise<Buffer> {
  const cols = 3;
  const tileW = 512;
  const tileH = 341;
  const gap = 8;
  const rows = Math.ceil(DESIGNS.length / cols);
  const width = cols * tileW + (cols - 1) * gap;
  const height = rows * tileH + (rows - 1) * gap;

  const tiles = await Promise.all(
    DESIGNS.map(async (d, i) => ({
      input: await sharp(designFile(d))
        .resize(tileW, tileH, { fit: "cover" })
        .toBuffer(),
      left: (i % cols) * (tileW + gap),
      top: Math.floor(i / cols) * (tileH + gap),
    })),
  );

  const labels = DESIGNS.map((d, i) =>
    h(
      "div",
      {
        position: "absolute",
        left: (i % cols) * (tileW + gap) + 16,
        top: Math.floor(i / cols) * (tileH + gap) + tileH - 58,
        height: 42,
        paddingLeft: 18,
        paddingRight: 18,
        display: "flex",
        alignItems: "center",
        borderRadius: 21,
        backgroundColor: "rgba(20, 15, 12, 0.72)",
        color: "#ffffff",
        fontFamily: "Montserrat",
        fontWeight: 500,
        fontSize: 22,
      },
      `${i + 1}. ${d.name}`,
    ),
  );
  const svg = await satori(
    h(
      "div",
      { display: "flex", width, height, position: "relative" },
      labels,
    ) as never,
    { width, height, fonts: fonts() },
  );

  return sharp({
    create: { width, height, channels: 3, background: "#ffffff" },
  })
    .composite([...tiles, { input: Buffer.from(svg), top: 0, left: 0 }])
    .jpeg({ quality: 86 })
    .toBuffer();
}
