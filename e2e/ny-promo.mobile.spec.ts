import { test, expect } from "@playwright/test";

/** Новогодний попап на телефоне: телефонная карточка, целиком в окне. */
const TITLE = "Новогодняя акция: скидка 27% на все услуги";

test.use({ storageState: { cookies: [], origins: [] } });

test("NY-m. телефонная карточка 358×700 (или меньше), с полем 16px", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-10T12:00:00+03:00"));
  await page.goto("/");
  await expect(page.getByRole("dialog", { name: TITLE })).toBeVisible({
    timeout: 10_000,
  });
  const card = page.locator("[data-promo-card]");
  await expect(card).toHaveAttribute("data-promo-card", "mobile");
  const vp = page.viewportSize()!;
  const box = (await card.boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(358.5);
  expect(box.x).toBeGreaterThanOrEqual(15.5);
  expect(box.y).toBeGreaterThanOrEqual(15.5);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height - 15.5);
  // Пропорции макета сохраняются при масштабе.
  expect(box.width / box.height).toBeCloseTo(358 / 700, 2);
});
