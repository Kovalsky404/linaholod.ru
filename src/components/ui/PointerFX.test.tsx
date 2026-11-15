import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { PointerFX } from "./PointerFX";

/**
 * Свой курсор. Проверяем обещания, а не пиксели (холста в jsdom нет):
 * - включается только для мыши/трекпада и без «уменьшить движение»;
 * - режимы: над кнопкой — ореол, над полем ввода — прячется (каретка);
 * - перо/палец — системный курсор;
 * - за собой убирает класс с <html>, иначе курсор пропал бы совсем.
 */

function mockMedia({ fine, reduced }: { fine: boolean; reduced: boolean }) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        matches: query.includes("pointer: fine")
          ? fine
          : query.includes("reduced-motion")
            ? reduced
            : false,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList,
  );
}

const cursor = () => document.querySelector<HTMLElement>(".custom-cursor");
const html = () => document.documentElement;

function move(pointerType: string, x = 100, y = 100) {
  fireEvent.pointerMove(window, { pointerType, clientX: x, clientY: y });
}

beforeEach(() => {
  // jsdom не рисует на canvas — компонент переживает отсутствие контекста.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => {
  vi.restoreAllMocks();
  html().classList.remove("has-custom-cursor");
});

describe("PointerFX", () => {
  it("1. сенсорный экран — ничего не рендерит, курсор системный", () => {
    mockMedia({ fine: false, reduced: false });
    render(<PointerFX />);
    expect(cursor()).toBeNull();
    expect(html()).not.toHaveClass("has-custom-cursor");
  });

  it("2. «уменьшить движение» — тоже системный курсор", () => {
    mockMedia({ fine: true, reduced: true });
    render(<PointerFX />);
    expect(cursor()).toBeNull();
  });

  it("3. мышь: класс на <html>, курсор появляется при движении", () => {
    mockMedia({ fine: true, reduced: false });
    render(<PointerFX />);
    expect(html()).toHaveClass("has-custom-cursor");
    expect(cursor()).toHaveAttribute("data-visible", "false"); // до движения скрыт
    expect(cursor()).toHaveAttribute("aria-hidden", "true");

    move("mouse");
    expect(cursor()).toHaveAttribute("data-visible", "true");
  });

  it("4. режимы: кнопка — ореол, поле ввода — каретка, остальное — обычный", () => {
    mockMedia({ fine: true, reduced: false });
    const { getByRole, getByText } = render(
      <div>
        <PointerFX />
        <button type="button">
          <span>Купить</span>
        </button>
        <input aria-label="Сумма" />
        <input type="radio" aria-label="Дизайн" />
        <p>Текст</p>
      </div>,
    );

    // Вложенный в кнопку элемент — тоже «над кнопкой» (closest).
    fireEvent.pointerOver(getByText("Купить"));
    expect(cursor()).toHaveAttribute("data-mode", "hover");

    fireEvent.pointerOver(getByRole("textbox", { name: "Сумма" }));
    expect(cursor()).toHaveAttribute("data-mode", "text");

    // radio — это выбор, а не ввод текста: ореол, а не каретка.
    fireEvent.pointerOver(getByRole("radio", { name: "Дизайн" }));
    expect(cursor()).toHaveAttribute("data-mode", "hover");

    fireEvent.pointerOver(getByText("Текст"));
    expect(cursor()).toHaveAttribute("data-mode", "idle");
  });

  it("5. перо или палец на гибридном устройстве — свой курсор прячется", () => {
    mockMedia({ fine: true, reduced: false });
    render(<PointerFX />);
    move("mouse");
    expect(cursor()).toHaveAttribute("data-visible", "true");
    move("pen");
    expect(cursor()).toHaveAttribute("data-visible", "false");
  });

  it("6. нажатие сжимает круг, отпускание возвращает", () => {
    mockMedia({ fine: true, reduced: false });
    render(<PointerFX />);
    fireEvent.pointerDown(window);
    expect(cursor()).toHaveAttribute("data-pressed", "true");
    fireEvent.pointerUp(window);
    expect(cursor()).toHaveAttribute("data-pressed", "false");
  });

  it("7. размонтирование возвращает системный курсор", () => {
    // Уход на /studio размонтирует хром сайта: класс обязан сняться, иначе
    // cursor:none остался бы на странице без своего курсора.
    mockMedia({ fine: true, reduced: false });
    const { unmount } = render(<PointerFX />);
    expect(html()).toHaveClass("has-custom-cursor");
    unmount();
    expect(html()).not.toHaveClass("has-custom-cursor");
  });
});
