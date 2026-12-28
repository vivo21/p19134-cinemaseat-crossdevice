// 回归 2 例（g1–g2）：旧桌面路径可用、移动端支付跳转正确。
// g1 用宽容契约：旧路径 /show/{id} 直接 200 或重定向到新深链后 200 都算可用。
// g2 走完整支付链路（用 show 26 整单，与锁座组隔离）：选座 → 结账参数 →
// 确认 → checkout-done → /pay/stub 桩支付页可达。
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser } from "playwright-core";
import {
  BASE,
  VIEWPORTS,
  closePool,
  launchBrowser,
  newPage,
  openSeatPage,
} from "./harness";

const REGRESSION_SHOW_ID = 26; // 极光计划：h_06 厅 4 行 × 6 列 = 24 座。
const REGRESSION_TITLE = "极光计划";

describe("回归", () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await launchBrowser();
  });

  afterAll(async () => {
    await browser?.close();
    await closePool();
  });

  it("g1 旧桌面路径可用", async () => {
    const page = await newPage(browser, VIEWPORTS.desktop);
    const res = await page.goto(`${BASE}/show/21`);
    // 无论直接渲染还是重定向，最终必须 200。
    expect(res?.status()).toBe(200);
    // 落地 URL 是旧路径或新深链（/show/21 或 /show/21/seat）。
    expect(page.url()).toMatch(/\/show\/21(\/seat)?$/);
    await page.waitForSelector('[data-testid="show-title"]');
  });

  it("g2 移动端支付跳转正确", async () => {
    const { page, status } = await openSeatPage(browser, VIEWPORTS.phone, REGRESSION_SHOW_ID);
    expect(status).toBe(200);
    await page.waitForSelector('[data-testid="seat-A-1"]');

    // 点选两座（组件内部惰性建会话并锁座），等选中态落定。
    await page.locator('[data-testid="seat-A-1"]').click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="seat-A-1"]')?.getAttribute("aria-pressed") ===
        "true",
    );
    await page.locator('[data-testid="seat-A-2"]').click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="seat-A-2"]')?.getAttribute("aria-pressed") ===
        "true",
    );

    // 结账：URL 必须带 show 与 seats 参数（座号升序、逗号分隔）。
    await page.locator('[data-testid="checkout-button"]').click();
    await page.waitForURL((u) => new URL(u).pathname === "/checkout");
    const url = decodeURIComponent(page.url());
    expect(url).toContain(`show=${REGRESSION_SHOW_ID}`);
    expect(url).toContain("seats=A-1,A-2");

    // 确认页：订单摘要含片名与两个座号。
    await page.waitForSelector('[data-testid="order-summary"]');
    const summary = (await page.locator('[data-testid="order-summary"]').textContent())!;
    expect(summary).toContain(REGRESSION_TITLE);
    expect(summary).toContain("A-1");
    expect(summary).toContain("A-2");

    // 确认下单 → checkout-done 页 + 桩支付链接。
    await page.locator('[data-testid="checkout-confirm"]').click();
    await page.waitForURL((u) => new URL(u).pathname === "/checkout-done");
    await page.waitForSelector('[data-testid="checkout-done"]');
    const payLink = page.locator('[data-testid="pay-link"]');
    expect(await payLink.count()).toBe(1);
    const href = (await payLink.getAttribute("href")) ?? "";
    expect(href.startsWith("/pay/stub")).toBe(true);

    // 支付链接可达：本地回环桩页出现。
    await payLink.click();
    await page.waitForURL((u) => new URL(u).pathname === "/pay/stub");
    await page.waitForSelector('[data-testid="pay-stub"]');
  });
});