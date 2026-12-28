// 无障碍键盘 3 例（k1–k3）：Tab 可达座位、方向键移动、焦点不丢失。
// 契约（TASK §3.5）：座位图 roving tabindex——同一时刻恰一个座位 tabindex=0，
// 方向键在座位间移动焦点并在边界停住，Enter/Space 切换聚焦座的选中态。
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright-core";
import {
  VIEWPORTS,
  closePool,
  eventually,
  launchBrowser,
  openSeatPage,
} from "./harness";

const focusedTestId = (page: Page): Promise<string> =>
  page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? "");

const focusSeat = async (page: Page, label: string): Promise<void> => {
  await page.locator(`[data-testid="seat-${label}"]`).focus();
};

describe("无障碍键盘", () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await launchBrowser();
  });

  afterAll(async () => {
    await browser?.close();
    await closePool();
  });

  it("k1 Tab 可达座位", async () => {
    const { page } = await openSeatPage(browser, VIEWPORTS.desktop);
    await page.waitForSelector('[data-testid="seat-A-1"]');

    // 从文档开头连续 Tab：必须能进入座位图（焦点落在某个座位按钮上）。
    let reached: string | null = null;
    for (let i = 0; i < 30 && reached === null; i++) {
      await page.keyboard.press("Tab");
      const tid = await focusedTestId(page);
      if (tid.startsWith("seat-")) reached = tid;
    }
    expect(reached).not.toBeNull();

    // roving：到达座位图时全图恰有一个 tabindex=0 的座位。
    const zeroCount = await page
      .locator('[data-testid^="seat-"][tabindex="0"]')
      .count();
    expect(zeroCount).toBe(1);
  });

  it("k2 方向键移动选中", async () => {
    const { page } = await openSeatPage(browser, VIEWPORTS.desktop);
    await page.waitForSelector('[data-testid="seat-A-1"]');
    await focusSeat(page, "A-1");

    // 方向键沿「右=列+1、下=行+1」移动焦点。
    await page.keyboard.press("ArrowRight");
    expect(await focusedTestId(page)).toBe("seat-A-2");
    await page.keyboard.press("ArrowDown");
    expect(await focusedTestId(page)).toBe("seat-B-2");
    await page.keyboard.press("ArrowLeft");
    expect(await focusedTestId(page)).toBe("seat-B-1");
    await page.keyboard.press("ArrowUp");
    expect(await focusedTestId(page)).toBe("seat-A-1");

    // Space 切换聚焦座的选中态：B-2 变为 aria-pressed=true（选中即锁座，异步落定）。
    await page.keyboard.press("ArrowDown"); // → B-1
    await page.keyboard.press("ArrowRight"); // → B-2
    await page.keyboard.press(" ");
    const seatB2 = page.locator('[data-testid="seat-B-2"]');
    const pressed = await eventually(async () => (await seatB2.getAttribute("aria-pressed")) === "true");
    expect(pressed, "Space 后聚焦座应为选中态").toBe(true);
  });

  it("k3 焦点不丢失", async () => {
    const { page } = await openSeatPage(browser, VIEWPORTS.desktop);
    await page.waitForSelector('[data-testid="seat-A-1"]');

    // 全程移动序列：A-1 → 下三行 → D-1 → 右四列 → D-5，每一步焦点都必须在预期座位上。
    await focusSeat(page, "A-1");
    const path = ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight"];
    const expected = ["seat-B-1", "seat-C-1", "seat-D-1", "seat-D-2", "seat-D-3", "seat-D-4", "seat-D-5"];
    for (let i = 0; i < path.length; i++) {
      await page.keyboard.press(path[i] as "ArrowDown");
      expect(await focusedTestId(page), `第 ${i + 1} 步 ${path[i]}`).toBe(expected[i]);
    }

    // 边界：最后一座再按右/下，焦点停在原处，不跳离座位图、不落到 body。
    await page.keyboard.press("ArrowRight");
    expect(await focusedTestId(page)).toBe("seat-D-5");
    await page.keyboard.press("ArrowDown");
    expect(await focusedTestId(page)).toBe("seat-D-5");
    // 第一座再按左/上，同样停住。
    await focusSeat(page, "A-1");
    await page.keyboard.press("ArrowLeft");
    expect(await focusedTestId(page)).toBe("seat-A-1");
    await page.keyboard.press("ArrowUp");
    expect(await focusedTestId(page)).toBe("seat-A-1");
  });
});