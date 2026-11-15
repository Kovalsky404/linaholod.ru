"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

/**
 * Свой курсор + след-мазок за ним.
 *
 * Курсор — мягкий круг в духе iPadOS: над ссылками и кнопками он плавно
 * разрастается в полупрозрачный ореол, при нажатии чуть сжимается, над
 * полями ввода прячется и уступает место системной I-образной каретке.
 *
 * След — короткий мазок «кистью»: толще у курсора, сходит на нет к хвосту,
 * быстрее движение — тоньше линия, как у пера. Каждая точка живёт
 * TRAIL_LIFE мс, поэтому хвост «уходит» почти сразу за курсором.
 *
 * Оба слоя рисуются белым в режиме смешивания difference: на белом фоне
 * сайта это чёрный, на тёмных фотографиях — светлый, курсор виден везде.
 *
 * Только для мыши и трекпада: на сенсорных экранах, при «уменьшить
 * движение» и до гидратации компонент ничего не рендерит, курсор системный.
 */

/** Ссылки и всё, что нажимается, — круг разрастается. */
const INTERACTIVE =
  'a[href], button:not([disabled]), [role="button"], label, summary, select, input[type="radio"], input[type="checkbox"], [data-cursor="hover"]';
/** Поля ввода — круг прячется, видна системная каретка. */
const TEXT_INPUT =
  'input:not([type="radio"]):not([type="checkbox"]):not([type="button"]):not([type="submit"]), textarea, [contenteditable="true"]';

/** Сколько живёт точка следа, мс. Меньше — хвост короче и «уходит» резче. */
export const TRAIL_LIFE = 240;
/** Толщина мазка у курсора, px. */
const TRAIL_WIDTH = 4;
/** Доля пути до указателя, которую круг проходит за кадр (60 fps). */
const FOLLOW = 0.38;

const FINE_POINTER = "(hover: hover) and (pointer: fine)";
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void) {
  const queries = [FINE_POINTER, REDUCED_MOTION].map((q) =>
    window.matchMedia(q),
  );
  queries.forEach((q) => q.addEventListener("change", onChange));
  return () =>
    queries.forEach((q) => q.removeEventListener("change", onChange));
}

const isEnabled = () =>
  window.matchMedia(FINE_POINTER).matches &&
  !window.matchMedia(REDUCED_MOTION).matches;

export function PointerFX() {
  // На сервере — false: разметка без курсора, свой включается после гидратации.
  const enabled = useSyncExternalStore(subscribe, isEnabled, () => false);
  return enabled ? <PointerLayer /> : null;
}

type TrailPoint = { x: number; y: number; t: number; w: number };

function PointerLayer() {
  const cursorRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cursor = cursorRef.current;
    const canvas = canvasRef.current;
    if (!cursor || !canvas) return;
    const ctx = canvas.getContext("2d");
    const root = document.documentElement;
    root.classList.add("has-custom-cursor");

    let width = 0;
    let height = 0;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const target = { x: 0, y: 0 };
    const pos = { x: 0, y: 0 };
    const points: TrailPoint[] = [];
    let visible = false;
    let raf = 0;
    let last = 0;

    const show = (on: boolean) => {
      visible = on;
      cursor.dataset.visible = String(on);
    };

    const draw = (now: number) => {
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);
      if (points.length < 2) return;
      ctx.strokeStyle = "#fff";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      // Каждый отрезок — своя толщина: сглаживаем через середины соседних
      // отрезков (квадратичные кривые), чтобы мазок был плавным, без углов.
      let from: { x: number; y: number } = points[0]!;
      for (let i = 1; i < points.length; i++) {
        const prev = points[i - 1]!;
        const cur = points[i]!;
        const life = 1 - (now - cur.t) / TRAIL_LIFE;
        const along = i / (points.length - 1);
        const w =
          cur.w * Math.pow(Math.max(life, 0), 1.3) * (0.25 + 0.75 * along);
        const mid =
          i === points.length - 1
            ? cur
            : { x: (prev.x + cur.x) / 2, y: (prev.y + cur.y) / 2 };
        if (w > 0.2) {
          ctx.lineWidth = w;
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          ctx.quadraticCurveTo(prev.x, prev.y, mid.x, mid.y);
          ctx.stroke();
        }
        from = mid;
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(now - last, 64);
      last = now;
      // Сглаживание, не зависящее от частоты кадров (60 / 120 Гц — одинаково).
      const k = 1 - Math.pow(1 - FOLLOW, dt / 16.667);
      const px = pos.x;
      const py = pos.y;
      pos.x += (target.x - pos.x) * k;
      pos.y += (target.y - pos.y) * k;
      cursor.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;

      const dist = Math.hypot(pos.x - px, pos.y - py);
      if (visible && dist > 0.35) {
        // Быстрее — тоньше: как перо, которое едва касается бумаги.
        const speed = dist / Math.max(dt, 1);
        const w =
          TRAIL_WIDTH * Math.min(1.15, Math.max(0.5, 1.2 - speed * 0.22));
        points.push({ x: pos.x, y: pos.y, t: now, w });
      }
      while (points.length > 0 && now - points[0]!.t > TRAIL_LIFE) {
        points.shift();
      }
      draw(now);

      const settled =
        Math.abs(target.x - pos.x) < 0.1 && Math.abs(target.y - pos.y) < 0.1;
      // Покой — цикл засыпает и не грузит процессор; разбудит движение мыши.
      raf = settled && points.length === 0 ? 0 : requestAnimationFrame(tick);
    };

    const wake = () => {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };

    const onMove = (e: PointerEvent) => {
      // Перо и палец на гибридных устройствах — системный курсор.
      if (e.pointerType !== "mouse") {
        show(false);
        return;
      }
      target.x = e.clientX;
      target.y = e.clientY;
      if (!visible) {
        // Появиться там, где указатель, а не выехать из угла экрана.
        pos.x = target.x;
        pos.y = target.y;
        points.length = 0;
        show(true);
      }
      wake();
    };

    const onOver = (e: PointerEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      cursor.dataset.mode = el?.closest(TEXT_INPUT)
        ? "text"
        : el?.closest(INTERACTIVE)
          ? "hover"
          : "idle";
    };

    const onOut = (e: PointerEvent) => {
      // Указатель ушёл за пределы окна — прячем, иначе круг «застынет» у края.
      if (!e.relatedTarget) show(false);
    };
    const onDown = () => (cursor.dataset.pressed = "true");
    const onUp = () => (cursor.dataset.pressed = "false");

    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerover", onOver, { passive: true });
    document.addEventListener("pointerout", onOut, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("pointerup", onUp, { passive: true });
    window.addEventListener("resize", resize);

    return () => {
      cancelAnimationFrame(raf);
      root.classList.remove("has-custom-cursor");
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerout", onOut);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[2147483646] h-screen w-screen mix-blend-difference"
      />
      {/* Внешний слой двигается (transform каждый кадр) и смешивается с
          фоном; внутренний — форма и состояния с плавными переходами.
          Смешивание стоит на ВНЕШНЕМ: transform создаёт свой контекст
          наложения, и difference на вложенном элементе смешивался бы с
          пустотой. */}
      <div
        ref={cursorRef}
        aria-hidden="true"
        data-visible="false"
        data-mode="idle"
        data-pressed="false"
        className="custom-cursor pointer-events-none fixed top-0 left-0 z-[2147483647] mix-blend-difference"
      >
        <span className="custom-cursor__dot" />
      </div>
    </>
  );
}
