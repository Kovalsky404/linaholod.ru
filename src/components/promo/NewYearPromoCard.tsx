"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import Image from "next/image";
import { Forum, Montserrat, Playfair_Display } from "next/font/google";

/**
 * Карточка новогоднего попапа «−27%». Вёрстка 1:1 из макета (ny-promo,
 * reference.html): компьютер 960×540, телефон 358×700, все размеры, цвета,
 * тени и отступы — как в макете.
 *
 * Модуль грузится ТОЛЬКО при открытии попапа (динамический import в
 * NewYearPromo): вместе с ним — три шрифта и фон. preload: false у шрифтов
 * обязателен — иначе Next вставил бы их предзагрузку в <head> каждой
 * страницы, ведь попап подключён в общем лейауте.
 */

const forum = Forum({
  weight: "400",
  subsets: ["latin", "cyrillic"],
  display: "swap",
  preload: false,
});
const montserrat = Montserrat({
  weight: ["300", "700"],
  subsets: ["latin", "cyrillic"],
  display: "swap",
  preload: false,
});
const playfair = Playfair_Display({
  weight: "600",
  subsets: ["latin", "cyrillic"],
  display: "swap",
  preload: false,
});

const FORUM = `${forum.style.fontFamily}, Georgia, serif`;

const MONTSERRAT = `${montserrat.style.fontFamily}, system-ui, sans-serif`;
const PLAYFAIR = `${playfair.style.fontFamily}, Georgia, serif`;

export type PromoVariant = "desktop" | "mobile";

export const PROMO_CARD = {
  desktop: { w: 960, h: 540, bg: "/promo/lina-ny-bg-desktop.webp" },
  mobile: { w: 358, h: 700, bg: "/promo/lina-ny-bg-mobile.webp" },
} as const;

/** ≥ 640px — компьютерная версия, уже — телефонная. */
export function variantFor(viewportWidth: number): PromoVariant {
  return viewportWidth >= 640 ? "desktop" : "mobile";
}

/**
 * Масштаб карточки: целиком в окне с полем 16px, но не больше 100%.
 * Нижняя граница — чтобы на крохотном окне масштаб не ушёл в ноль/минус.
 */
export function fitScale(vw: number, vh: number, w: number, h: number) {
  return Math.max(0.1, Math.min(1, (vw - 32) / w, (vh - 32) / h));
}

function measure() {
  const variant = variantFor(window.innerWidth);
  const { w, h } = PROMO_CARD[variant];
  return {
    variant,
    scale: fitScale(window.innerWidth, window.innerHeight, w, h),
  };
}

/**
 * Дождаться шрифтов и фона перед показом — чтобы окно не появлялось с
 * системными шрифтами и пустой рамкой. Не дольше timeoutMs: при медленной
 * сети лучше показать окно с подменным шрифтом, чем не показать вовсе.
 */
export async function preparePromo(variant: PromoVariant, timeoutMs = 2500) {
  const tasks: Promise<unknown>[] = [];
  const fonts = typeof document !== "undefined" ? document.fonts : undefined;
  if (fonts?.load) {
    // Текст-образец обязателен: шрифты Google разбиты по unicode-range, без
    // кириллицы в образце загрузилась бы только латиница.
    tasks.push(
      fonts.load(`400 40px ${FORUM}`, "НОВОГОДНЯЯ АКЦИЯ ДО 31 ДЕКАБРЯ"),
      fonts.load(`300 46px ${MONTSERRAT}`, "LINA H."),
      fonts.load(`700 24px ${MONTSERRAT}`, "ЗАПИСАТЬСЯ В TELEGRAM"),
      fonts.load(`600 184px ${PLAYFAIR}`, "−27%"),
    );
  }
  if (typeof window !== "undefined" && "Image" in window) {
    const img = new window.Image();
    img.src = PROMO_CARD[variant].bg;
    tasks.push(
      typeof img.decode === "function"
        ? img.decode().catch(() => undefined)
        : new Promise((resolve) => {
            img.onload = img.onerror = () => resolve(undefined);
          }),
    );
  }
  await Promise.race([
    Promise.allSettled(tasks),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

const GOLD = "linear-gradient(180deg, #f8e3a3 0%, #e0b866 48%, #b98a3e 100%)";
const CREAM = "linear-gradient(180deg, #fffaee 0%, #f4e8cc 60%, #e2cd9f 100%)";
const DIVIDER =
  "linear-gradient(90deg, rgba(224,184,102,0) 0%, #e0b866 12%, #f1d58f 50%, #e0b866 88%, rgba(224,184,102,0) 100%)";

/**
 * Текст с градиентной заливкой (background-clip: text) и тенью.
 *
 * Тень — отдельным слоем ПОД текстом (text-shadow у прозрачной копии), а не
 * filter: drop-shadow на самом тексте: в Safari filter на тексте с
 * background-clip: text заставляет его пропадать или размываться. Оба слоя
 * лежат в одной ячейке grid и совпадают попиксельно; копия скрыта от
 * скринридера и выделения.
 */
function GradientText({
  as: Tag,
  gradient,
  shadow,
  style,
  children,
}: {
  as: "h2" | "p" | "span";
  gradient: string;
  shadow: string;
  style: CSSProperties;
  children: ReactNode;
}) {
  return (
    <Tag style={{ ...style, display: Tag === "span" ? "inline-grid" : "grid" }}>
      <span
        aria-hidden="true"
        style={{
          gridArea: "1 / 1",
          color: "transparent",
          textShadow: shadow,
          userSelect: "none",
        }}
      >
        {children}
      </span>
      <span
        style={{
          gridArea: "1 / 1",
          background: gradient,
          WebkitBackgroundClip: "text",
          backgroundClip: "text",
          color: "transparent",
          WebkitTextFillColor: "transparent",
        }}
      >
        {children}
      </span>
    </Tag>
  );
}

/** Значения макета для двух версий — без округлений и «почти». */
const SPEC = {
  desktop: {
    close: { top: 20, right: 22, bg: "rgba(4,24,10,0.55)" },
    paddingTop: 30,
    brand: { size: 46, shadow: "0 2px 10px rgba(0,0,0,0.45)" },
    rule: { mt: 14, w: 420 },
    title: {
      mt: 14,
      size: 40,
      ls: "0.07em",
      shadow: "0 2px 6px rgba(0,0,0,0.5)",
    },
    big: { mt: 6, size: 184, lh: 0.9, shadow: "0 6px 18px rgba(0,0,0,0.45)" },
    sub: { mt: 8, size: 28, lh: 1, shadow: "0 2px 10px rgba(0,0,0,0.6)" },
    date: {
      mt: 22,
      gap: 18,
      line: 86,
      size: 26,
      shadow: "0 2px 6px rgba(0,0,0,0.5)",
    },
    cta: {
      mt: 23,
      w: 456,
      h: 66,
      size: 24,
      shadow:
        "0 12px 28px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.8), inset 0 -3px 8px rgba(160,120,50,0.25)",
    },
  },
  mobile: {
    close: { top: 18, right: 18, bg: "rgba(4,24,10,0.6)" },
    paddingTop: 166,
    brand: { size: 26, shadow: "0 2px 8px rgba(0,0,0,0.5)" },
    rule: { mt: 10, w: 200 },
    title: {
      mt: 12,
      size: 23,
      ls: "0.06em",
      shadow: "0 2px 5px rgba(0,0,0,0.5)",
    },
    big: { mt: 8, size: 112, lh: 0.92, shadow: "0 4px 12px rgba(0,0,0,0.45)" },
    sub: { mt: 6, size: 19, lh: 1.3, shadow: "0 2px 8px rgba(0,0,0,0.6)" },
    date: {
      mt: 14,
      gap: 12,
      line: 40,
      size: 17,
      shadow: "0 2px 5px rgba(0,0,0,0.5)",
    },
    cta: {
      mt: 18,
      w: 290,
      h: 52,
      size: 15,
      shadow:
        "0 10px 22px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.8), inset 0 -3px 6px rgba(160,120,50,0.25)",
    },
  },
} as const;

export function NewYearPromoCard({
  onClose,
  telegramHref,
}: {
  onClose: () => void;
  telegramHref: string;
}) {
  // Карточка рендерится только в браузере (модуль грузится при открытии),
  // поэтому размеры окна можно читать сразу.
  const [view, setView] = useState(measure);
  useEffect(() => {
    const onResize = () => setView(measure());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const { variant, scale } = view;
  const { w, h, bg } = PROMO_CARD[variant];
  const s = SPEC[variant];
  const isDesktop = variant === "desktop";

  return (
    // Обёртка занимает место карточки ПОСЛЕ масштаба: transform не меняет
    // раскладку, и без неё уменьшенная карточка сидела бы в коробке 960×540.
    <div style={{ position: "relative", width: w * scale, height: h * scale }}>
      <div
        data-promo-card={variant}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: w,
          height: h,
          overflow: "hidden",
          background: "#062610",
          color: "#f7eedb",
          fontFamily: MONTSERRAT,
          textAlign: "center",
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
      >
        <Image
          src={bg}
          alt=""
          fill
          unoptimized
          loading="eager"
          sizes={`${w}px`}
          style={{ objectFit: "cover" }}
        />

        <button
          type="button"
          aria-label="Закрыть"
          onClick={onClose}
          style={{
            position: "absolute",
            top: s.close.top,
            right: s.close.right,
            zIndex: 2,
            width: 44,
            height: 44,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 0,
            borderRadius: "50%",
            border: "1px solid rgba(224,184,102,0.55)",
            background: s.close.bg,
            color: "#f3e6c3",
            cursor: "pointer",
          }}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>

        <div
          style={{
            position: "relative",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            paddingTop: s.paddingTop,
          }}
        >
          <p
            style={{
              margin: 0,
              paddingLeft: "0.16em",
              fontFamily: MONTSERRAT,
              fontWeight: 300,
              fontSize: s.brand.size,
              lineHeight: 1,
              letterSpacing: "0.16em",
              color: "#f7f1e4",
              textShadow: s.brand.shadow,
            }}
          >
            LINA H.
          </p>

          <div
            aria-hidden="true"
            style={{
              marginTop: s.rule.mt,
              width: s.rule.w,
              height: 1,
              background: DIVIDER,
            }}
          />

          <GradientText
            as="h2"
            gradient={GOLD}
            shadow={s.title.shadow}
            style={{
              margin: `${s.title.mt}px 0 0`,
              paddingLeft: s.title.ls,
              fontFamily: FORUM,
              fontWeight: 400,
              fontSize: s.title.size,
              lineHeight: 1,
              letterSpacing: s.title.ls,
              textTransform: "uppercase",
            }}
          >
            Новогодняя акция
          </GradientText>

          <GradientText
            as="p"
            gradient={CREAM}
            shadow={s.big.shadow}
            style={{
              margin: `${s.big.mt}px 0 0`,
              fontFamily: PLAYFAIR,
              fontWeight: 600,
              fontSize: s.big.size,
              lineHeight: s.big.lh,
              letterSpacing: "-0.01em",
              fontVariantNumeric: "lining-nums",
            }}
          >
            −27%
          </GradientText>

          <p
            style={{
              margin: `${s.sub.mt}px 0 0`,
              paddingLeft: "0.05em",
              fontFamily: FORUM,
              fontSize: s.sub.size,
              lineHeight: s.sub.lh,
              letterSpacing: "0.05em",
              textTransform: "uppercase",
              whiteSpace: isDesktop ? "nowrap" : undefined,
              color: "#f5ecd8",
              textShadow: s.sub.shadow,
            }}
          >
            {isDesktop ? (
              "На все услуги в честь 2027 года"
            ) : (
              <>
                На все услуги
                <br />в честь 2027 года
              </>
            )}
          </p>

          <div
            style={{
              marginTop: s.date.mt,
              display: "flex",
              alignItems: "center",
              gap: s.date.gap,
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: s.date.line,
                height: 1,
                background:
                  "linear-gradient(90deg, rgba(224,184,102,0) 0%, #e0b866 100%)",
              }}
            />
            <GradientText
              as="span"
              gradient={GOLD}
              shadow={s.date.shadow}
              style={{
                paddingLeft: "0.12em",
                fontFamily: FORUM,
                fontSize: s.date.size,
                lineHeight: 1,
                letterSpacing: "0.12em",
                textTransform: "uppercase",
              }}
            >
              До 31 декабря
            </GradientText>
            <span
              aria-hidden="true"
              style={{
                width: s.date.line,
                height: 1,
                background:
                  "linear-gradient(90deg, #e0b866 0%, rgba(224,184,102,0) 100%)",
              }}
            />
          </div>

          <a
            href={telegramHref}
            target="_blank"
            rel="noopener noreferrer"
            // Переход в Telegram — тоже закрытие: окно больше не покажется.
            onClick={onClose}
            style={{
              marginTop: s.cta.mt,
              width: s.cta.w,
              height: s.cta.h,
              boxSizing: "border-box",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 999,
              border: "1px solid rgba(255,240,205,0.9)",
              background:
                "linear-gradient(180deg, #fff9ea 0%, #f3e6c3 55%, #e3cc95 100%)",
              boxShadow: s.cta.shadow,
              color: "#0d2715",
              fontFamily: MONTSERRAT,
              fontWeight: 700,
              fontSize: s.cta.size,
              lineHeight: 1,
              letterSpacing: "0.01em",
              textTransform: "uppercase",
              textDecoration: "none",
            }}
          >
            Записаться в Telegram
          </a>
        </div>
      </div>
    </div>
  );
}
