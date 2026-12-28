// SSR 与水合 5 例（h1–h5）：首屏 HTML 自带座位节点、深链刷新 200、
// 路由跳转不整页刷新、水合无 mismatch 警告、客户端与服务端场次时间一致。
// 期望值独立推出：座位标签来自 allSeats oracle，时间来自 oracleFormatShowStart，
// 都不读被测实现的输出再自证。
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser } from "playwright-core";
import {
  BASE,
  SHOW_ID,
  VIEWPORTS,
  allSeats,
  api,
  closePool,
  launchBrowser,
  newPage,
  openSeatPage,
  oracleFormatShowStart,
  showInfo,
} from "./harness";

const SEAT_PATH = `/show/${SHOW_ID}/seat`;

describe("SSR 与水合", () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await launchBrowser();
  });

  afterAll(async () => {
    await browser?.close();
    await closePool();
  });

  it("h1 首屏 HTML 含座位节点", async () => {
    // 原始 HTML（无 JS 执行）：服务端渲染的契约页必须自带全部座位节点。
    const seats = await allSeats(SHOW_ID);
    expect(seats).toHaveLength(20);
    const res = await api("GET", SEAT_PATH);
    expect(res.status).toBe(200);
    for (const s of seats) {
      expect(res.text).toContain(`data-testid="seat-${s.seat_label}"`);
    }
    const seatNodes = res.text.match(/data-testid="seat-[A-D]-\d+"/g) ?? [];
    expect(seatNodes.length).toBe(20);
  });

  it("h2 深链刷新 200", async () => {
    const { page, status } = await openSeatPage(browser, VIEWPORTS.desktop);
    expect(status).toBe(200);
    await page.waitForSelector('[data-testid="seat-A-1"]');

    // 刷新（重新走服务端渲染）：仍须 200 且座位图完整再现。
    const res = await page.reload();
    expect(res?.status()).toBe(200);
    await page.waitForSelector('[data-testid="seat-D-5"]');
    // 只数座位按钮（.seat-btn）：[data-testid^="seat-"] 会误匹配 seat-refresh 等控件。
    const seatNodes = await page.locator(".seat-btn").count();
    expect(seatNodes).toBe(20);
  });

  it("h3 路由跳转不整页刷新", async () => {
    const page = await newPage(browser, VIEWPORTS.desktop);
    await page.goto(`${BASE}/shows`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-testid^="show-card-"]');

    // 在 window 上放标记：整页刷新会清掉它，客户端导航不会。
    await page.evaluate(() => {
      (window as unknown as Record<string, unknown>).__ssr_nav_marker = "keep-me";
    });
    await page.locator('[data-testid^="show-card-"]').first().click();
    await page.waitForURL((u) => new URL(u).pathname !== "/shows", { timeout: 15000 });

    const marker = await page.evaluate(
      () => (window as unknown as Record<string, unknown>).__ssr_nav_marker,
    );
    expect(marker).toBe("keep-me");
    // 落地页已就绪（场次标题出现）。
    await page.waitForSelector('[data-testid="show-title"]');
  });

  it("h4 水合无 mismatch 警告", async () => {
    const page = await newPage(browser, VIEWPORTS.phone);
    const noise: string[] = [];
    const bad = (t: string) => /hydrat|mismatch|did not match|server-rendered/i.test(t);
    page.on("console", (m) => {
      if ((m.type() === "error" || m.type() === "warning") && bad(m.text())) noise.push(m.text());
    });
    page.on("pageerror", (e) => {
      if (bad(String(e))) noise.push(String(e));
    });

    await page.goto(`${BASE}${SEAT_PATH}`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForSelector('[data-testid="seat-A-1"]');
    // 等一帧客户端交互就绪，确保水合已完成再下结论。
    await page.waitForTimeout(500);
    expect(noise).toEqual([]);
  });

  it("h5 客户端与服务端场次时间一致", async () => {
    const info = await showInfo(SHOW_ID);
    expect(info).not.toBeNull();
    const expected = oracleFormatShowStart(info!.startIso);

    // 服务端：原始 HTML 里的 show-start 文本。
    const raw = await api("GET", SEAT_PATH);
    expect(raw.status).toBe(200);
    const m = /data-testid="show-start"[^>]*>([^<]+)</.exec(raw.text);
    expect(m?.[1]?.trim()).toBe(expected);

    // 客户端：等水合完成（座位图为客户端组件）后取 DOM 文本。
    const { page } = await openSeatPage(browser, VIEWPORTS.phone);
    await page.waitForSelector('[data-testid="seat-A-1"]');
    const clientText = (
      await page.locator('[data-testid="show-start"]').textContent()
    )!.trim();
    expect(clientText).toBe(expected);
  });
});