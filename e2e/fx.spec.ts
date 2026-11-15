import { test, expect } from "@playwright/test";

/**
 * Свой курсор и мягкая прокрутка на десктопе (мышь), в настоящем Chromium.
 */

test("FX1. курсор появляется, над полем ввода — системная каретка", async ({
  page,
}) => {
  await page.goto("/certificates");
  await expect(page.locator("html")).toHaveClass(/has-custom-cursor/);
  const cursor = page.locator(".custom-cursor");

  await page.mouse.move(300, 300);
  await expect(cursor).toHaveAttribute("data-visible", "true");

  const buy = page.getByRole("button", { name: "Купить сертификат" });
  await buy.hover();
  await expect(cursor).toHaveAttribute("data-mode", "hover");
  // Системный курсор над кнопкой скрыт — виден только свой.
  expect(await buy.evaluate((el) => getComputedStyle(el).cursor)).toBe("none");

  const input = page.getByRole("textbox", { name: /Своя сумма/ });
  await input.hover();
  await expect(cursor).toHaveAttribute("data-mode", "text");
  expect(await input.evaluate((el) => getComputedStyle(el).cursor)).toBe(
    "text",
  );
});

test("FX2. колесо прокручивает плавно, а не скачком", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveClass(/\blenis\b/);
  await page.mouse.move(700, 500);
  await page.mouse.wheel(0, 600);
  // Сразу после колеса страница ещё в пути — Lenis доводит позицию плавно.
  await page.waitForTimeout(50);
  const early = await page.evaluate(() => window.scrollY);
  expect(early).toBeLessThan(600);
  await expect
    .poll(() => page.evaluate(() => Math.round(window.scrollY)), {
      timeout: 4_000,
    })
    .toBe(600);
});
