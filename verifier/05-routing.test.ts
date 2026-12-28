// 路由与数据 4 例（r1–r4）：深链 200、不存在场次 404、场次列表分页、接口失败显示重试。
// 分页期望由 showsPage oracle（start_time ASC, id ASC 排序后切片）独立推出；
// 故障路径走 lib/faults 接缝（POST /api/faults/seats），不靠碰运气制造 503。
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser } from "playwright-core";
import {
  BASE,
  SHOW_ID,
  VIEWPORTS,
  api,
  closePool,
  errorCode,
  launchBrowser,
  newPage,
  openSeatPage,
  showsPage,
} from "./harness";

const SEAT_PATH = `/show/${SHOW_ID}/seat`;

describe("路由与数据", () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await launchBrowser();
  });

  afterAll(async () => {
    await browser?.close();
    await closePool();
  });

  it("r1 深链 /show/21/seat 返回 200", async () => {
    const res = await api("GET", SEAT_PATH);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type") ?? "").toContain("text/html");
    expect(res.text).toContain('data-testid="show-title"');
    expect(res.text).toContain('data-testid="seat-A-1"');
  });

  it("r2 不存在场次返回 404", async () => {
    const page = await newPage(browser, VIEWPORTS.desktop);
    // 不存在的场次 id：404 + 统一 not-found 标记。
    const res = await page.goto(`${BASE}/show/9999/seat`);
    expect(res?.status()).toBe(404);
    await page.waitForSelector('[data-testid="not-found"]');
    // 非数字 id 同样 404，不得泄漏 500。
    const res2 = await page.goto(`${BASE}/show/abc/seat`);
    expect(res2?.status()).toBe(404);
  });

  it("r3 场次列表分页", async () => {
    const page = await newPage(browser, VIEWPORTS.desktop);
    await page.goto(`${BASE}/shows`, { waitUntil: "domcontentloaded" });

    // 第 1 页：12 张卡片，次序与 oracle 一致，页码信息正确。
    const oracle1 = await showsPage(1);
    expect(oracle1).toHaveLength(12);
    let cards = page.locator('[data-testid^="show-card-"]');
    expect(await cards.count()).toBe(12);
    const ids1 = await cards.evaluateAll((els) =>
      els.map((e) => e.getAttribute("data-testid")),
    );
    expect(ids1).toEqual(oracle1.map((o) => `show-card-${o.id}`));
    expect((await page.locator('[data-testid="page-info"]').textContent())!.trim()).toBe(
      "第 1 / 5 页",
    );

    // 下一页：URL 变化后第 2 页内容与 oracle 一致。
    await page.locator('[data-testid="page-next"]').click();
    await page.waitForURL(/page=2/);
    await page.waitForFunction(
      () => document.body.innerText.includes("第 2 / 5 页"),
      undefined,
      { timeout: 15000 },
    );
    const oracle2 = await showsPage(2);
    cards = page.locator('[data-testid^="show-card-"]');
    expect(await cards.count()).toBe(12);
    const ids2 = await cards.evaluateAll((els) =>
      els.map((e) => e.getAttribute("data-testid")),
    );
    expect(ids2).toEqual(oracle2.map((o) => `show-card-${o.id}`));

    // 越界页：404。
    const res = await page.goto(`${BASE}/shows?page=6`);
    expect(res?.status()).toBe(404);
  });

  it("r4 接口失败显示重试", async () => {
    // 故障接缝契约：POST /api/faults/seats { show_id, fail } 切换座位数据源可用性。
    const off = await api("POST", "/api/faults/seats", { body: { show_id: SHOW_ID, fail: true } });
    expect(off.status).toBe(200);

    // API 层：座位接口回 503 + SEAT_SOURCE_UNAVAILABLE。
    const seatsRes = await api("GET", `/api/shows/${SHOW_ID}/seats`);
    expect(seatsRes.status).toBe(503);
    expect(errorCode(seatsRes)).toBe("SEAT_SOURCE_UNAVAILABLE");

    // 页面层：首屏仍正常（RSC 不依赖故障中的接口），点「刷新座位」触发客户端重取。
    const { page } = await openSeatPage(browser, VIEWPORTS.phone);
    await page.waitForSelector('[data-testid="seat-A-1"]');
    await page.locator('[data-testid="seat-refresh"]').click();
    await page.waitForSelector('[data-testid="seat-error"]');
    expect(await page.locator('[data-testid="seat-retry"]').count()).toBe(1);

    // 数据源仍故障：再点重试不崩、错误保持。
    await page.locator('[data-testid="seat-retry"]').click();
    await page.waitForTimeout(300);
    expect(await page.locator('[data-testid="seat-error"]').count()).toBe(1);

    // 恢复数据源：点重试后错误条消失。
    const on = await api("POST", "/api/faults/seats", { body: { show_id: SHOW_ID, fail: false } });
    expect(on.status).toBe(200);
    await page.locator('[data-testid="seat-retry"]').click();
    await page.waitForSelector('[data-testid="seat-error"]', { state: "detached" });
  });
});