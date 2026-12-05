import { test, expect } from "@playwright/test";

/**
 * Новогодний попап «−27%» в настоящем браузере (компьютер).
 * Часы страницы фиксируем: акция идёт до 31.12.2026 23:59:59 МСК.
 */
const TITLE = "Новогодняя акция: скидка 27% на все услуги";
const DURING = new Date("2026-12-10T12:00:00+03:00");
const AFTER = new Date("2027-01-01T00:00:01+03:00");

test.use({ storageState: { cookies: [], origins: [] } });

test("NY1. через 5 с — компьютерная карточка 960×540, «−10%» не показывается", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.clock.setFixedTime(DURING);
  await page.goto("/");
  const dialog = page.getByRole("dialog", { name: TITLE });
  await expect(dialog).toBeVisible({ timeout: 10_000 });

  const card = page.locator("[data-promo-card]");
  await expect(card).toHaveAttribute("data-promo-card", "desktop");
  const box = (await card.boundingBox())!;
  expect(Math.round(box.width)).toBe(960);
  expect(Math.round(box.height)).toBe(540);

  await expect(
    page.getByRole("dialog", { name: "Скидка 10% на первый заказ" }),
  ).toHaveCount(0);
});

test("NY2. Esc закрывает, ключ записан, после перезагрузки окна нет", async ({
  page,
}) => {
  await page.clock.setFixedTime(DURING);
  await page.goto("/");
  const dialog = page.getByRole("dialog", { name: TITLE });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(
    await page.evaluate(() => localStorage.getItem("ny2027-promo-dismissed")),
  ).toBe("1");

  await page.reload();
  await page.waitForTimeout(6_500);
  await expect(page.getByRole("dialog", { name: TITLE })).toHaveCount(0);
});

test("NY3. клик по оверлею закрывает окно", async ({ page }) => {
  await page.clock.setFixedTime(DURING);
  await page.goto("/");
  const dialog = page.getByRole("dialog", { name: TITLE });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await page.mouse.click(8, 400);
  await expect(dialog).toBeHidden();
});

test("NY4. на узком окне (768) карточка уменьшается и целиком помещается", async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.clock.setFixedTime(DURING);
  await page.goto("/");
  await expect(page.getByRole("dialog", { name: TITLE })).toBeVisible({
    timeout: 10_000,
  });
  const box = (await page.locator("[data-promo-card]").boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(15.5);
  expect(box.x + box.width).toBeLessThanOrEqual(768 - 15.5);
  expect(Math.round(box.width)).toBe(Math.round(768 - 32));
});

test("NY5. после окончания акции новогоднего окна нет, «−10%» вернулся", async ({
  page,
}) => {
  await page.clock.setFixedTime(AFTER);
  await page.goto("/");
  await expect(
    page.getByRole("dialog", { name: "Скидка 10% на первый заказ" }),
  ).toBeVisible({ timeout: 8_000 });
  await page.waitForTimeout(3_000);
  await expect(page.getByRole("dialog", { name: TITLE })).toHaveCount(0);
});
