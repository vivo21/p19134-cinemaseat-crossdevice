// b1–b5 断点布局（TASK §7）：三宽不横滚、座位可点、选座面板不遮挡、
// 390 下页头折叠、结账按钮始终可见。判分用 Playwright 真实布局测量。
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { Browser } from "playwright-core";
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

const VP_ENTRIES = Object.entries(H.VIEWPORTS) as [keyof typeof H.VIEWPORTS, { width: number; height: number }][];

async function openOrFail(vp: { width: number; height: number }) {
  const { page, status } = await H.openSeatPage(browser, vp);
  if (status !== 200) {
    await page.close();
    throw new Error(`契约路由 /show/${H.SHOW_ID}/seat 不可用（HTTP ${status}）：选座页必须存在`);
  }
  await page.waitForSelector('[data-testid="seatmap-grid"]', { timeout: 15000 });
  return page;
}

describe("断点布局", () => {
  test("b1 三宽下页面与座位图容器不横向滚动", async () => {
    for (const [name, vp] of VP_ENTRIES) {
      const page = await openOrFail(vp);
      const m = await page.evaluate(() => {
        const vp = document.querySelector('[data-testid="seatmap-viewport"]') as HTMLElement | null;
        return {
          docScrollW: document.documentElement.scrollWidth,
          innerW: window.innerWidth,
          vpW: vp ? vp.getBoundingClientRect().width : -1,
        };
      });
      await page.close();
      expect(m.docScrollW, `${name} 页面横向滚动宽 ${m.docScrollW} > ${m.innerW}`).toBeLessThanOrEqual(m.innerW + 1);
      expect(m.vpW, `${name} 座位图容器宽 ${m.vpW} 超出视口 ${m.innerW}`).toBeLessThanOrEqual(m.innerW + 1);
    }
  });

  test("b2 三宽下每个座位完整可见、命中区 ≥32px 且可点中", async () => {
    for (const [name, vp] of VP_ENTRIES) {
      const page = await openOrFail(vp);
      const seats = page.locator(".seat-btn");
      const n = await seats.count();
      expect(n, `${name} 座位数 ${n} ≠ ${H.SHOW_SEAT_COUNT}`).toBe(H.SHOW_SEAT_COUNT);
      for (let i = 0; i < n; i++) {
        const seat = seats.nth(i);
        await seat.scrollIntoViewIfNeeded();
        const box = await seat.boundingBox();
        expect(box, `${name} 第 ${i} 座无边界盒`).not.toBeNull();
        if (!box) continue;
        expect(box.x, `${name} 第 ${i} 座越出左边界`).toBeGreaterThanOrEqual(-0.5);
        expect(box.x + box.width, `${name} 第 ${i} 座越出右边界`).toBeLessThanOrEqual(vp.width + 0.5);
        expect(box.width, `${name} 第 ${i} 座命中区宽 ${box.width} < 32`).toBeGreaterThanOrEqual(32);
        expect(box.height, `${name} 第 ${i} 座命中区高 ${box.height} < 32`).toBeGreaterThanOrEqual(32);
        // 命中测试：座中心点必须落在该座位（或其子节点）上，不被遮挡。
        const hit = await page.evaluate(({ x, y }) => {
          const el = document.elementFromPoint(x, y);
          return el ? el.closest(".seat-btn") !== null : false;
        }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
        expect(hit, `${name} 第 ${i} 座中心被其他元素遮挡`).toBe(true);
      }
      await page.close();
    }
  });

  test("b3 选座面板存在且不遮挡最后一排座位", async () => {
    for (const [name, vp] of VP_ENTRIES) {
      const page = await openOrFail(vp);
      const bar = page.locator('[data-testid="selection-bar"]');
      expect(await bar.isVisible(), `${name} 缺少选座面板`).toBe(true);
      // 滚到底部静止态：最后一排座位不得被固定底栏盖住。
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(150);
      const lastSeat = page.locator(".seat-btn").last();
      await lastSeat.scrollIntoViewIfNeeded();
      const sb = await lastSeat.boundingBox();
      const bb = await bar.boundingBox();
      expect(sb, `${name} 末座无边界盒`).not.toBeNull();
      expect(bb, `${name} 底栏无边界盒`).not.toBeNull();
      if (sb && bb) {
        expect(sb.y + sb.height, `${name} 末座被选座面板遮挡`).toBeLessThanOrEqual(bb.y + 1);
      }
      await page.close();
    }
  });

  test("b4 390 宽页头折叠为导航按钮，1440 宽直接展开", async () => {
    const phone = await openOrFail(H.VIEWPORTS.phone);
    const toggle = phone.locator('[data-testid="nav-toggle"]');
    expect(await toggle.isVisible(), "390 宽应显示导航折叠按钮").toBe(true);
    const navHidden = await phone.evaluate(() => {
      const nav = document.querySelector(".site-nav") as HTMLElement | null;
      return nav ? getComputedStyle(nav).display === "none" : false;
    });
    expect(navHidden, "390 宽关闭态下导航链接应隐藏").toBe(true);
    await phone.close();

    const desk = await openOrFail(H.VIEWPORTS.desktop);
    const deskToggleHidden = await desk.evaluate(() => {
      const t = document.querySelector('[data-testid="nav-toggle"]') as HTMLElement | null;
      return t ? getComputedStyle(t).display === "none" : false;
    });
    expect(deskToggleHidden, "1440 宽应隐藏折叠按钮").toBe(true);
    const navVisible = await desk.evaluate(() => {
      const nav = document.querySelector(".site-nav") as HTMLElement | null;
      return nav ? getComputedStyle(nav).display !== "none" : false;
    });
    expect(navVisible, "1440 宽导航链接应可见").toBe(true);
    await desk.close();
  });

  test("b5 三宽下结账按钮始终在视口内", async () => {
    for (const [name, vp] of VP_ENTRIES) {
      const page = await openOrFail(vp);
      const btn = page.locator('[data-testid="checkout-button"]');
      expect(await btn.isVisible(), `${name} 缺少结账按钮`).toBe(true);
      const box = await btn.boundingBox();
      expect(box, `${name} 结账按钮无边界盒`).not.toBeNull();
      if (box) {
        expect(box.y, `${name} 结账按钮顶部出界`).toBeGreaterThanOrEqual(-0.5);
        expect(box.y + box.height, `${name} 结账按钮底部出视口`).toBeLessThanOrEqual(vp.height + 0.5);
      }
      await page.close();
    }
  });
});