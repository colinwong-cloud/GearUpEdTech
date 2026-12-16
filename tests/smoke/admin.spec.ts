import { expect, test } from "@playwright/test";

const ADMIN_USER = process.env.ADMIN_CONSOLE_USER || "ci-admin";
const ADMIN_PASS = process.env.ADMIN_CONSOLE_PASS || "ci-pass";

test.describe("Admin smoke", () => {
  test("admin login reveals all required tabs", async ({ page }) => {
    await page.goto("/admin");

    await page.getByPlaceholder("帳號").fill(ADMIN_USER);
    await page.getByPlaceholder("密碼").fill(ADMIN_PASS);
    await page.getByRole("button", { name: "登入" }).click();

    await expect(page.getByRole("button", { name: "業務概覽" })).toBeVisible();
    await expect(page.getByRole("button", { name: "配額維護" })).toBeVisible();
    await expect(page.getByRole("button", { name: "學生練習摘要" })).toBeVisible();
    await expect(page.getByRole("button", { name: "刪除帳戶" })).toBeVisible();
    await expect(page.getByRole("button", { name: "電郵通知" })).toBeVisible();
    await expect(page.getByRole("button", { name: "題目管理" })).toBeVisible();
    await expect(page.getByRole("button", { name: "付款狀態查詢" })).toBeVisible();
    await expect(page.getByRole("button", { name: "折扣碼維護" })).toBeVisible();
    await expect(page.getByRole("button", { name: "練習印花卡" })).toBeVisible();
    await expect(page.getByRole("button", { name: "主頁公告" })).toBeVisible();
  });

  test("付款狀態查詢 includes 付款狀態更新 subsection", async ({ page }) => {
    await page.goto("/admin");

    await page.getByPlaceholder("帳號").fill(ADMIN_USER);
    await page.getByPlaceholder("密碼").fill(ADMIN_PASS);
    await page.getByRole("button", { name: "登入" }).click();

    await page.getByRole("button", { name: "付款狀態查詢" }).click();
    await expect(page.getByRole("heading", { name: "付款狀態查詢" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "付款狀態更新" })).toBeVisible();
  });

  test("題目管理 shows pending review bulk actions", async ({ page }) => {
    await page.goto("/admin");

    await page.getByPlaceholder("帳號").fill(ADMIN_USER);
    await page.getByPlaceholder("密碼").fill(ADMIN_PASS);
    await page.getByRole("button", { name: "登入" }).click();

    await page.getByRole("button", { name: "題目管理" }).click();
    await expect(page.getByRole("heading", { name: "待審題目" })).toBeVisible();
    await expect(page.getByRole("button", { name: "批准所選題目" })).toBeVisible();
    await expect(page.getByRole("button", { name: "拒絕所選題目" })).toBeVisible();
  });
});
