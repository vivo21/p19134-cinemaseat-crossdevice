// t1–t4 触控手势（TASK §7）：双指缩放、单击选座、长按看座位信息、
// 滚动与选座不冲突。判分用 CDP Input.dispatchTouchEvent 发真实触摸序列。
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { Browser, CDPSession, Page } from "playwright-core";
import * as H from "./harness";

let browser: Browser;

beforeAll(async () => {
  browser = await H.launchBrowser();
  await H.resetDb();
}, 180000);

afterAll(async () => {
  await browser?.close();
  await H.closePool();
});

type TouchPoint = { x: number; y: number; id: number };

async function openTouchPage(): Promise<{ page: Page; cdp: CDPSession }> {
  const page = await browser.newPage({ viewport: H.VIEWPORTS.phone, hasTouch: true });
  page.setDefaultTimeout(15000);
  const res = await page.goto(`${H.BASE}/show/${H.SHOW_ID}/seat`, { waitUntil: "domcontentloaded" });
  if (!res || res.status() !== 200) {
    const st = res ? res.status() : 0;
    await page.close();
    throw new Error(`契约路由 /show/${H.SHOW_ID}/seat 不可用（HTTP ${st}）：选座页必须存在`);
  }
  await page.waitForSelector('[data-testid="seatmap-grid"]', { timeout: 15000 });
  const cdp = await page.context().newCDPSession(page);
  return { page, cdp };
}

type TouchType = "touchStart" | "touchMove" | "touchEnd" | "touchCancel";

async function touch(cdp: CDPSession, type: TouchType, points: TouchPoint[]): Promise<void> {
  await cdp.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id, radiusX: 1, radiusY: 1, force: 1 })),
  });
}

async function seatCenter(page: Page, label: string): Promise<{ x: number; y: number }> {
  const seat = page.locator(`[data-testid="seat-${label}"]`);
  await seat.scrollIntoViewIfNeeded();
  const box = await seat.boundingBox();
  if (!box) throw new Error(`座位 ${label} 无边界盒`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function zoomScale(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.querySelector('[data-testid="seatmap-zoom"]') as HTMLElement | null;
    if (!el) return -1;
    const t = getComputedStyle(el).transform;
    if (!t || t === "none") return 1;
    const m = /matrix\(([^)]+)\)/.exec(t);
    if (!m) return -1;
    const parts = m[1].split(",").map((s) => Number(s.trim()));
    return Math.hypot(parts[0], parts[1]);
  });
}

async function selectedCount(page: Page): Promise<number> {
  return page.locator('.seat-btn[aria-pressed="true"]').count();
}

describe("触控手势", () => {
  test("t1 双指外扩改变座位图缩放比例，且不误选座位", async () => {
    const { page, cdp } = await openTouchPage();
    const mapBox = await page.locator('[data-testid="seatmap-viewport"]').boundingBox();
    expect(mapBox).not.toBeNull();
    if (!mapBox) return;
    const cx = mapBox.x + mapBox.width / 2;
    const cy = mapBox.y + Math.min(mapBox.height / 2, 300);

    await touch(cdp, "touchStart", [
      { x: cx - 50, y: cy, id: 1 },
      { x: cx + 50, y: cy, id: 2 },
    ]);
    for (let step = 1; step <= 5; step++) {
      const spread = 50 + step * 30;
      await touch(cdp, "touchMove", [
        { x: cx - spread, y: cy, id: 1 },
        { x: cx + spread, y: cy, id: 2 },
      ]);
      await page.waitForTimeout(40);
    }
    const scale = await zoomScale(page);
    await touch(cdp, "touchEnd", []);
    expect(scale, "双指外扩后座位图缩放比例应 > 1.1").toBeGreaterThan(1.1);
    expect(await selectedCount(page), "缩放手势不得选中座位").toBe(0);
    await page.close();
  });

  test("t2 单击选中座位（aria-pressed 翻转）", async () => {
    const { page } = await openTouchPage();
    const target = "B-1";
    const c = await seatCenter(page, target);
    await page.touchscreen.tap(c.x, c.y);
    const seat = page.locator(`[data-testid="seat-${target}"]`);
    const pressed = await H.eventually(async () => (await seat.getAttribute("aria-pressed")) === "true");
    expect(pressed, `单击后座位 ${target} 应为选中态`).toBe(true);
    expect(await selectedCount(page), "只应选中一个座位").toBe(1);
    await page.close();
  });

  test("t3 长按 ≥500ms 弹出座位信息，松开后收起且不选中", async () => {
    const { page, cdp } = await openTouchPage();
    const target = "C-1";
    const c = await seatCenter(page, target);
    await touch(cdp, "touchStart", [{ x: c.x, y: c.y, id: 1 }]);
    await page.waitForTimeout(700);
    const pop = page.locator('[data-testid="seat-info-pop"]');
    const popShown = await H.eventually(() => pop.isVisible());
    expect(popShown, "长按 700ms 后应弹出座位信息").toBe(true);
    const popText = (await pop.locator('[data-testid="seat-info-label"]').textContent()) ?? "";
    expect(popText, "座位信息应含座号").toContain(target);
    await touch(cdp, "touchEnd", []);
    const popGone = await H.eventually(async () => !(await pop.isVisible()));
    expect(popGone, "松开后座位信息应收起").toBe(true);
    expect(await selectedCount(page), "长按不得选中座位").toBe(0);
    await page.close();
  });

  test("t4 单指纵向滑动只滚动不选座、不缩放", async () => {
    const { page, cdp } = await openTouchPage();
    // 页面可能不足一屏（无滚动空间）：注入撑高块制造滚动条件，判分后移除。
    await page.evaluate(() => {
      const spacer = document.createElement("div");
      spacer.setAttribute("data-testid", "test-scroll-spacer");
      spacer.style.height = "600px";
      document.body.appendChild(spacer);
    });
    const mapBox = await page.locator('[data-testid="seatmap-viewport"]').boundingBox();
    expect(mapBox).not.toBeNull();
    if (!mapBox) return;
    const cx = mapBox.x + mapBox.width / 2;
    const cy = mapBox.y + Math.min(mapBox.height / 2, 300);
    const before = await page.evaluate(() => window.scrollY);

    await touch(cdp, "touchStart", [{ x: cx, y: cy, id: 1 }]);
    for (let step = 1; step <= 6; step++) {
      await touch(cdp, "touchMove", [{ x: cx, y: cy - step * 25, id: 1 }]);
      await page.waitForTimeout(30);
    }
    await touch(cdp, "touchEnd", []);
    await page.waitForTimeout(200);

    expect(await selectedCount(page), "纵向滑动不得选中座位").toBe(0);
    expect(await zoomScale(page), "纵向滑动不得改变缩放").toBeCloseTo(1, 1);
    const after = await page.evaluate(() => window.scrollY);
    expect(after, "纵向滑动应滚动页面（座位页高于视口）").toBeGreaterThan(before);
    await page.close();
  });
});