// 判分夹具：HTTP 客户端 + 数据库断言通道 + 独立 oracle + 浏览器启动。
// 期望值一律由 TASK.md §3 契约与「从库里全量读出的座位/场次」在 JS 侧独立推出，
// 不复用被测接口的 SQL，也不调用被测实现的函数——实现自证不了自己。
import { spawnSync } from "node:child_process";
import path from "node:path";
import pg from "pg";
import type { Browser, Page } from "playwright-core";

const { Pool } = pg;

const PG = { host: "127.0.0.1", port: 5433, user: "postgres", password: "clawhunt123" };
export const DB_NAME = "cinemaseat";
export const DB_URL =
  process.env.CINEMASEAT_DB_URL ||
  `postgres://postgres:clawhunt123@127.0.0.1:5433/${DB_NAME}`;
export const PORT = Number(process.env.CINEMASEAT_PORT ?? 8202);
export const BASE = `http://127.0.0.1:${PORT}`;
export const ROOT = process.cwd();

// 三档判分视口（TASK §3.1）：手机 / 平板 / 桌面。
export const VIEWPORTS = {
  phone: { width: 390, height: 844 },
  tablet: { width: 768, height: 1024 },
  desktop: { width: 1440, height: 900 },
} as const;

// 测试用场次与座位（seed 确定性）：show 21 = 沙丘档案，h_05 厅 4 行 × 5 列 = 20 座。
export const SHOW_ID = 21;
export const SHOW_SEAT_COUNT = 20;
export const SEAT_COLS = 5;
export const ROW_LABELS = ["A", "B", "C", "D"] as const;

const pool = new Pool({ ...PG, database: DB_NAME, max: 16, application_name: "cinemaseat-verifier" });

export async function q(sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  const r = await pool.query(sql, params);
  return r.rows;
}

export async function one(sql: string, params: unknown[] = []): Promise<Record<string, unknown> | undefined> {
  return (await q(sql, params))[0];
}

export async function exec(sql: string, params: unknown[] = []): Promise<void> {
  await pool.query(sql, params);
}

export async function closePool(): Promise<void> {
  await pool.end();
}

// —— HTTP 客户端 ——
export interface ApiResult {
  status: number;
  body: any;
  text: string;
  headers: Headers;
}

export async function api(
  method: string,
  p: string,
  opts: { body?: unknown; cookie?: string; redirect?: RequestRedirect } = {},
): Promise<ApiResult> {
  // 逐请求关闭连接：Node fetch 默认 keep-alive，Next 的 HTTP 服务约 5s 会半关闭空闲连接；
  // 用例之间若有空闲间隙，复用旧连接发 POST 会偶发 ECONNRESET 假红（p19696/p18893 实测）。
  const headers: Record<string, string> = { connection: "close" };
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.cookie) headers.cookie = opts.cookie;
  const res = await fetch(`${BASE}${p}`, {
    method,
    headers,
    redirect: opts.redirect ?? "manual",
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body, text, headers: res.headers };
}

export function errorCode(r: ApiResult): string | undefined {
  return r.body?.error?.code;
}

export function sessionCookieOf(r: ApiResult): string | null {
  const sc = r.headers.get("set-cookie") ?? "";
  const m = /cs_session=([^;]*)/.exec(sc);
  return m ? `cs_session=${m[1]}` : null;
}

// 新建一个匿名会话，返回可直接放进 headers.cookie 的串。
export async function newSession(): Promise<string> {
  const res = await api("POST", "/api/session");
  if (res.status !== 200) throw new Error(`/api/session 失败：${res.status} ${res.text.slice(0, 200)}`);
  const cookie = sessionCookieOf(res);
  if (!cookie) throw new Error(`/api/session 未下发 cs_session：${res.headers.get("set-cookie")}`);
  return cookie;
}

// —— 脚本执行（migrate / seed 都可用 CINEMASEAT_DB_URL 指向任意库）——
export function runScript(rel: string, dbUrl: string): string {
  const r = spawnSync(process.execPath, [path.join(ROOT, rel)], {
    cwd: ROOT,
    env: { ...process.env, CINEMASEAT_DB_URL: dbUrl },
    encoding: "utf8",
    timeout: 180000,
  });
  if (r.status !== 0) {
    throw new Error(`${rel} 退出码 ${r.status}：${(r.stderr || r.stdout || "").trim().slice(-800)}`);
  }
  return (r.stdout ?? "").trim();
}

// 重灌判分库到与 global-setup 相同的初态：重建 public schema → 001 迁移 → seed。
export async function resetDb(): Promise<void> {
  await exec(`DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;`);
  runScript("scripts/migrate.js", DB_URL);
  runScript("scripts/seed.mjs", DB_URL);
}

// —— 独立 oracle：全量读出座位与场次，在 JS 侧推出期望 ——
export interface OracleSeat {
  id: number;
  show_id: number;
  seat_label: string;
  row_label: string;
  col_num: number;
  status: string;
}

export async function allSeats(showId?: number): Promise<OracleSeat[]> {
  const rows = showId
    ? await q(
        `SELECT id, show_id, seat_label, row_label, col_num, status
           FROM seats WHERE show_id = $1 ORDER BY row_label ASC, col_num ASC`,
        [showId],
      )
    : await q(
        `SELECT id, show_id, seat_label, row_label, col_num, status
           FROM seats ORDER BY show_id ASC, row_label ASC, col_num ASC`,
      );
  return rows.map((r) => ({
    id: Number(r.id),
    show_id: Number(r.show_id),
    seat_label: String(r.seat_label),
    row_label: String(r.row_label),
    col_num: Number(r.col_num),
    status: String(r.status),
  }));
}

export interface OracleShow {
  id: number;
  title: string;
  startIso: string;
  basePriceCents: number;
  seatCols: number;
}

export async function showInfo(showId: number): Promise<OracleShow | null> {
  const r = await one(
    `SELECT id, title, start_time, base_price_cents, seat_cols FROM shows WHERE id = $1`,
    [showId],
  );
  if (!r) return null;
  return {
    id: Number(r.id),
    title: String(r.title),
    startIso: new Date(r.start_time as Date).toISOString(),
    basePriceCents: Number(r.base_price_cents),
    seatCols: Number(r.seat_cols),
  };
}

// formatShowStart 的判分侧独立抄录（东八区纯算术，与 lib/domain.ts 同口径但独立实现）。
export function oracleFormatShowStart(iso: string): string {
  const t = new Date(new Date(iso).getTime() + 8 * 3600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())} ` +
    `${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`
  );
}

// 场次列表 oracle：按 start_time ASC, id ASC 排序后分页切片。
export async function showsPage(page: number, pageSize = 12): Promise<OracleShow[]> {
  const rows = await q(
    `SELECT id, title, start_time, base_price_cents, seat_cols
       FROM shows WHERE status = 'onsale' ORDER BY start_time ASC, id ASC`,
  );
  const all = rows.map((r) => ({
    id: Number(r.id),
    title: String(r.title),
    startIso: new Date(r.start_time as Date).toISOString(),
    basePriceCents: Number(r.base_price_cents),
    seatCols: Number(r.seat_cols),
  }));
  const start = (page - 1) * pageSize;
  return all.slice(start, start + pageSize);
}

// 活跃锁（未过期）查询：判分用它核对锁台账现场。
export async function activeLocks(showId: number): Promise<
  { seat_id: number; locked_by: string; expires_at: string }[]
> {
  const rows = await q(
    `SELECT seat_id, locked_by, expires_at FROM seat_locks
      WHERE show_id = $1 AND expires_at > now()`,
    [showId],
  );
  return rows.map((r) => ({
    seat_id: Number(r.seat_id),
    locked_by: String(r.locked_by),
    expires_at: new Date(r.expires_at as Date).toISOString(),
  }));
}

// —— 浏览器（Playwright Chromium 无头）——
// 内核从 ms-playwright 缓存解析（playwright-core 1.49.1 ↔ chromium-1148）；
// 全新环境先执行 npx -y playwright@1.49.1 install chromium。
export async function launchBrowser(): Promise<Browser> {
  let chromium: typeof import("playwright-core").chromium;
  try {
    ({ chromium } = await import("playwright-core"));
  } catch (e) {
    throw new Error(`缺少 playwright-core：先 npm ci（${(e as Error).message}）`);
  }
  try {
    return await chromium.launch({ headless: true });
  } catch (e) {
    throw new Error(
      `Chromium 内核不可用：先执行 npx -y playwright@1.49.1 install chromium（${(e as Error).message}）`,
    );
  }
}

// 新页面：固定视口 + 基础超时。
export async function newPage(browser: Browser, vp: { width: number; height: number }): Promise<Page> {
  const page = await browser.newPage({ viewport: vp });
  page.setDefaultTimeout(15000);
  return page;
}

// 轮询断言辅助：等待条件在超时内成立（React 状态更新/网络锁座是异步的，
// 事件触发后立刻做一次性检查会竞态）。返回最终是否成立。
export async function eventually(
  cond: () => Promise<boolean> | boolean,
  ms = 5000,
): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await cond()) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

// 打开选座页并等待座位图就绪；返回页面与响应状态。
export async function openSeatPage(
  browser: Browser,
  vp: { width: number; height: number },
  showId = SHOW_ID,
): Promise<{ page: Page; status: number }> {
  const page = await newPage(browser, vp);
  const res = await page.goto(`${BASE}/show/${showId}/seat`, { waitUntil: "domcontentloaded" });
  return { page, status: res ? res.status() : 0 };
}