import { expect, test } from "@playwright/test";

test.describe("ARKANOID classic draft (Soft #266)", () => {
  test("serves playable draft at /ark without changing the URL (rewrite)", async ({ page }) => {
    await page.goto("/ark");

    await expect(page).toHaveURL(/\/ark\/?$/);
    await expect(page).toHaveTitle(/GearUp Ark — 增分寶 GearUp Quiz/);
    await expect(page.locator(".title")).toHaveText("GearUp Ark");
    await expect(page.getByRole("button", { name: "開始" })).toBeVisible();
  });

  test("serves playable draft at /ARKANOID without login", async ({ page }) => {
    await page.goto("/ARKANOID");

    await expect(page).toHaveTitle(/GearUp Ark — 增分寶 GearUp Quiz/);
    await expect(page.locator(".title")).toHaveText("GearUp Ark");
    await expect(page.locator("#score")).toHaveText("0");
    await expect(page.locator("#ov-msg")).toHaveText("空白鍵或點擊發射");
    await expect(page.getByRole("button", { name: "開始" })).toBeVisible();
    await expect(page.getByRole("link", { name: "增分寶 GearUp Quiz" })).toHaveAttribute(
      "href",
      "https://www.gearupquiz.com/"
    );
  });

});