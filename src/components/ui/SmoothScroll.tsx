"use client";

import { useEffect } from "react";
import Lenis from "lenis";
import "lenis/dist/lenis.css";

/**
 * Мягкая инерционная прокрутка страницы (Lenis).
 *
 * Сглаживается только колесо мыши и трекпад; на телефоне прокрутка
 * остаётся родной (syncTouch выключен — системная инерция там лучше любой
 * имитации). При «уменьшить движение» Lenis сам отключает сглаживание.
 *
 * - anchors: якоря «#about» той же страницы едут плавно, с учётом
 *   scroll-margin секций и scroll-padding — туда же, куда ставил браузер;
 * - allowNestedScroll: внутри модалок, боковых панелей и мобильного меню
 *   прокрутка остаётся своей, Lenis её не перехватывает;
 * - stopInertiaOnNavigate: переход на другую страницу гасит инерцию.
 *
 * Модалки и меню блокируют страницу через body.style.overflow = "hidden".
 * Lenis крутит окно программно, и такой блок его не остановит — поэтому
 * следим за стилем body и ставим Lenis на паузу, пока страница заблокирована.
 */
export function SmoothScroll() {
  useEffect(() => {
    const lenis = new Lenis({
      autoRaf: true,
      lerp: 0.09,
      anchors: true,
      allowNestedScroll: true,
      stopInertiaOnNavigate: true,
    });

    const syncLock = () => {
      if (document.body.style.overflow === "hidden") lenis.stop();
      else lenis.start();
    };
    syncLock();
    const observer = new MutationObserver(syncLock);
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["style"],
    });

    return () => {
      observer.disconnect();
      lenis.destroy();
    };
  }, []);

  return null;
}
