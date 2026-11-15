import { test, expect } from "@playwright/test";

/** На телефоне свой курсор не включается: системное поведение пальца. */
test("FX-m. на сенсорном экране свой курсор не появляется", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("html")).not.toHaveClass(/has-custom-cursor/);
  await expect(page.locator(".custom-cursor")).toHaveCount(0);
});
