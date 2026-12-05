"use client";

import { useCallback, useEffect, useState, type ComponentType } from "react";
import { Modal } from "@/components/ui/Modal";
import {
  NY_PROMO_DELAY_MS,
  NY_PROMO_KEY,
  isNewYearPromoActive,
} from "@/lib/promo";
import { telegramMessage } from "@/lib/site-config";

type CardProps = { onClose: () => void; telegramHref: string };

/** Повторная попытка, если в момент показа открыто меню или другое окно. */
const RETRY_MS = 2000;

const TITLE = "Новогодняя акция: скидка 27% на все услуги";
const MESSAGE =
  "Здравствуйте! Пишу с сайта — хочу записаться по новогодней акции −27%.";

/**
 * Новогодний попап «−27% на все услуги».
 *
 * Механика — как у «−10% на первый заказ» (WelcomeOffer), который на время
 * акции отключён: тот же Modal (фокус-трап, Esc, клик по оверлею, блокировка
 * скролла, возврат фокуса), та же вежливость — не перебивать открытое меню
 * или другое окно.
 *
 * Отличия по заданию:
 * - показ через 5 с после загрузки;
 * - отметка в localStorage ставится при ЗАКРЫТИИ (крестик, оверлей, Esc,
 *   переход в Telegram) — значение «1» по ключу ny2027-promo-dismissed;
 * - после 31.12.2026 23:59:59 МСК компонент ничего не рендерит (проверка
 *   на клиенте).
 *
 * Сама карточка (вёрстка, три шрифта, фон) — отдельный модуль, грузится
 * только в момент открытия: тем, кто окно уже закрыл, ничего лишнего не
 * скачивается.
 */
export function NewYearPromo() {
  const [Card, setCard] = useState<ComponentType<CardProps> | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!isNewYearPromoActive()) return;
    try {
      if (window.localStorage.getItem(NY_PROMO_KEY) === "1") return;
    } catch {
      // Без localStorage закрытие не запомнить — окно всплывало бы на каждой
      // странице. Лучше не показывать вовсе (как и у «−10%»).
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const locked = () => document.body.style.overflow === "hidden";

    const tryOpen = async () => {
      if (cancelled || !isNewYearPromoActive()) return;
      if (locked()) {
        timer = setTimeout(tryOpen, RETRY_MS);
        return;
      }
      try {
        const mod = await import("./NewYearPromoCard");
        await mod.preparePromo(mod.variantFor(window.innerWidth));
        if (cancelled) return;
        // Пока грузились шрифты и фон, человек мог открыть меню или окно.
        if (locked()) {
          timer = setTimeout(tryOpen, RETRY_MS);
          return;
        }
        setCard(() => mod.NewYearPromoCard);
        setOpen(true);
      } catch {
        // Модуль не загрузился (обрыв сети) — просто не показываем.
      }
    };

    timer = setTimeout(tryOpen, NY_PROMO_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    try {
      window.localStorage.setItem(NY_PROMO_KEY, "1");
    } catch {
      // Не записалось — окно просто закроется до следующей загрузки.
    }
  }, []);

  if (!Card) return null;

  return (
    <Modal
      open={open}
      onClose={close}
      title={TITLE}
      appearance="custom"
      // Окно открылось само — фокус на панель, без рамки на крестике.
      initialFocus="panel"
    >
      <Card onClose={close} telegramHref={telegramMessage(MESSAGE)} />
    </Modal>
  );
}
