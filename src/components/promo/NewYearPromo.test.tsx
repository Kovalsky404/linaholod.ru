import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

// Шрифты Google в jsdom не загрузить — подменяем: тесту важна механика, а
// не начертания (вёрстка сверена с макетом в браузере).
vi.mock("next/font/google", () => {
  const font = (name: string) => () => ({
    className: name,
    style: { fontFamily: name },
  });
  return {
    Forum: font("Forum"),
    Montserrat: font("Montserrat"),
    Playfair_Display: font("Playfair Display"),
  };
});
// Ожидание шрифтов и фона — мгновенное: в jsdom картинки не грузятся.
vi.mock("./NewYearPromoCard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./NewYearPromoCard")>()),
  preparePromo: vi.fn(() => Promise.resolve()),
}));

import { NewYearPromo } from "./NewYearPromo";
import { fitScale, variantFor } from "./NewYearPromoCard";
import { NY_PROMO_DELAY_MS, NY_PROMO_KEY } from "@/lib/promo";

/**
 * Новогодний попап «−27%». Обещания задания:
 * - показ через 5 с, пока идёт акция; после 31.12.2026 23:59:59 МСК — ничего;
 * - закрытие крестиком, Esc, оверлеем и кнопкой Telegram пишет ключ
 *   ny2027-promo-dismissed=1, и окно больше не показывается;
 * - не перебивает открытое меню или окно;
 * - версия по ширине (≥ 640 — компьютер), масштаб — целиком в окне.
 */

const TITLE = "Новогодняя акция: скидка 27% на все услуги";
const DURING = new Date("2026-12-10T12:00:00+03:00");
const dialog = () => screen.queryByRole("dialog", { name: TITLE });

/** Продвинуть время и дождаться динамического import карточки. */
async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function setViewport(width: number, height: number) {
  Object.defineProperty(window, "innerWidth", {
    value: width,
    configurable: true,
  });
  Object.defineProperty(window, "innerHeight", {
    value: height,
    configurable: true,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(DURING);
  window.localStorage.clear();
  document.body.style.overflow = "";
  setViewport(1280, 800);
});
afterEach(() => {
  vi.useRealTimers();
  document.body.style.overflow = "";
});

describe("NewYearPromo · когда показывать", () => {
  it("1. во время акции — через 5 секунд, не раньше", async () => {
    render(<NewYearPromo />);
    await advance(NY_PROMO_DELAY_MS - 100);
    expect(dialog()).not.toBeInTheDocument();
    await advance(200);
    expect(dialog()).toBeInTheDocument();
    expect(dialog()).toHaveAttribute("aria-modal", "true");
  });

  it("2. после 31.12.2026 23:59:59 МСК — ничего не рендерит", async () => {
    vi.setSystemTime(new Date("2027-01-01T00:00:00+03:00"));
    const { container } = render(<NewYearPromo />);
    await advance(NY_PROMO_DELAY_MS * 3);
    expect(dialog()).not.toBeInTheDocument();
    expect(container).toBeEmptyDOMElement();
  });

  it("3. последняя секунда акции ещё входит в акцию", async () => {
    vi.setSystemTime(new Date("2026-12-31T23:59:50+03:00"));
    render(<NewYearPromo />);
    await advance(NY_PROMO_DELAY_MS + 10);
    // 23:59:55 — акция ещё идёт.
    expect(dialog()).toBeInTheDocument();
  });

  it("4. уже закрывали (ключ = 1) — не показывается", async () => {
    window.localStorage.setItem(NY_PROMO_KEY, "1");
    render(<NewYearPromo />);
    await advance(NY_PROMO_DELAY_MS * 3);
    expect(dialog()).not.toBeInTheDocument();
  });

  it("5. localStorage недоступен — не показывается вовсе", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    render(<NewYearPromo />);
    await advance(NY_PROMO_DELAY_MS * 3);
    expect(dialog()).not.toBeInTheDocument();
  });

  it("6. пока открыто меню или другое окно — ждёт", async () => {
    document.body.style.overflow = "hidden";
    render(<NewYearPromo />);
    await advance(NY_PROMO_DELAY_MS * 3);
    expect(dialog()).not.toBeInTheDocument();
    document.body.style.overflow = "";
    await advance(2100);
    expect(dialog()).toBeInTheDocument();
  });
});

describe("NewYearPromo · закрытие", () => {
  const open = async () => {
    render(<NewYearPromo />);
    await advance(NY_PROMO_DELAY_MS + 10);
    expect(dialog()).toBeInTheDocument();
  };

  it.each([
    [
      "крестик",
      () => fireEvent.click(screen.getByRole("button", { name: "Закрыть" })),
    ],
    ["Esc", () => fireEvent.keyDown(document, { key: "Escape" })],
    ["оверлей", () => fireEvent.mouseDown(dialog()!.previousElementSibling!)],
    [
      "кнопка Telegram",
      () =>
        fireEvent.click(
          screen.getByRole("link", { name: "Записаться в Telegram" }),
        ),
    ],
  ])(
    "7. закрытие (%s) пишет ключ и окно больше не возвращается",
    async (_, act) => {
      await open();
      act();
      expect(dialog()).not.toBeInTheDocument();
      expect(window.localStorage.getItem(NY_PROMO_KEY)).toBe("1");
    },
  );

  it("8. кнопка ведёт в рабочий Telegram в новой вкладке", async () => {
    await open();
    const link = screen.getByRole("link", { name: "Записаться в Telegram" });
    const url = new URL(link.getAttribute("href")!);
    expect(url.origin + url.pathname).toBe("https://t.me/holod_styling");
    expect(url.searchParams.get("text")).toContain("−27%");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });

  it("9. весь текст — HTML, а не картинка", async () => {
    await open();
    const d = dialog()!;
    expect(d).toHaveTextContent("LINA H.");
    expect(
      screen.getByRole("heading", { name: "Новогодняя акция" }),
    ).toBeInTheDocument();
    expect(d).toHaveTextContent("−27%");
    expect(d).toHaveTextContent("На все услуги в честь 2027 года");
    expect(d).toHaveTextContent("До 31 декабря");
    // Слой тени под градиентным текстом скрыт от скринридера — заголовок
    // читается один раз.
    expect(
      screen.getByRole("heading", { name: "Новогодняя акция" }),
    ).toHaveAccessibleName("Новогодняя акция");
  });
});

describe("NewYearPromo · версия и масштаб", () => {
  it("10. ≥ 640px — компьютер 960×540, уже — телефон 358×700", async () => {
    setViewport(375, 812);
    const { unmount } = render(<NewYearPromo />);
    await advance(NY_PROMO_DELAY_MS + 10);
    expect(document.querySelector("[data-promo-card]")).toHaveAttribute(
      "data-promo-card",
      "mobile",
    );
    unmount();
    expect(variantFor(639)).toBe("mobile");
    expect(variantFor(640)).toBe("desktop");
  });

  it("11. масштаб: целиком в окне с полем 16px и не больше 100%", () => {
    expect(fitScale(1440, 900, 960, 540)).toBe(1); // места с запасом — 1:1
    expect(fitScale(768, 1024, 960, 540)).toBeCloseTo((768 - 32) / 960);
    expect(fitScale(1280, 500, 960, 540)).toBeCloseTo((500 - 32) / 540);
    expect(fitScale(375, 812, 358, 700)).toBeCloseTo((375 - 32) / 358);
    expect(fitScale(5000, 5000, 960, 540)).toBe(1); // не увеличиваем
  });
});
