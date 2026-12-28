// 并发锁座 5 例（l1–l5）：HTTP 契约 + PG 锁台账双断言。
// 期望值由 TASK §3.4 契约独立推出：同座竞争只成一人（败方 409 SEAT_TAKEN 且提示含座号）、
// TTL 到期可被抢锁、已锁座不可再锁、并发不同座全部成功。
// 台账断言（activeLocks）判的是 seat_locks 表的现场，不复用被测实现的查询。
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  SHOW_ID,
  activeLocks,
  api,
  closePool,
  errorCode,
  exec,
  newSession,
  one,
  resetDb,
} from "./harness";

const seatIdByLabel = async (label: string): Promise<number> => {
  const r = await one(
    `SELECT id FROM seats WHERE show_id = $1 AND seat_label = $2`,
    [SHOW_ID, label],
  );
  if (!r) throw new Error(`seed 缺座位 ${label}（show ${SHOW_ID}）`);
  return Number(r.id);
};

const sessionIdOf = (cookie: string): string => cookie.replace(/^cs_session=/, "");

const lock = (cookie: string, seatId: number) =>
  api("POST", `/api/shows/${SHOW_ID}/lock`, { body: { seat_id: seatId }, cookie });

describe("并发锁座", () => {
  afterAll(async () => {
    await closePool();
  });

  beforeEach(async () => {
    await resetDb();
  });

  it("l1 两人抢同一座只成一人", async () => {
    const seatId = await seatIdByLabel("A-1");
    // 会话守卫前置：无会话锁座必须被拒（契约 §3.4 UNAUTHENTICATED）。
    const anon = await lock("", seatId);
    expect(anon.status).toBe(401);
    expect(errorCode(anon)).toBe("UNAUTHENTICATED");

    const a = await newSession();
    const b = await newSession();
    // 真并发：两个独立会话同时 POST 同一座位。
    const [ra, rb] = await Promise.all([lock(a, seatId), lock(b, seatId)]);
    const statuses = [ra.status, rb.status].sort((x, y) => x - y);
    expect(statuses).toEqual([200, 409]);
    const loser = ra.status === 409 ? ra : rb;
    expect(errorCode(loser)).toBe("SEAT_TAKEN");

    // 台账：活跃锁恰一行，归属赢家会话。
    const seatLocks = (await activeLocks(SHOW_ID)).filter((l) => l.seat_id === seatId);
    expect(seatLocks).toHaveLength(1);
    const winnerCookie = ra.status === 200 ? a : b;
    expect(seatLocks[0].locked_by).toBe(sessionIdOf(winnerCookie));
    const seat = await one(`SELECT status FROM seats WHERE id = $1`, [seatId]);
    expect(seat!.status).toBe("locked");
  });

  it("l2 失败回 409 并提示被占", async () => {
    const seatId = await seatIdByLabel("B-2");
    const a = await newSession();
    const b = await newSession();
    expect((await lock(a, seatId)).status).toBe(200);

    const rb = await lock(b, seatId);
    expect(rb.status).toBe(409);
    expect(errorCode(rb)).toBe("SEAT_TAKEN");
    // 提示文案必须含具体座号（B-2），用户才知道被占的是哪一座。
    expect(String(rb.body?.error?.message ?? "")).toContain("B-2");
  });

  it("l3 锁座超时释放", async () => {
    const seatId = await seatIdByLabel("C-3");
    const a = await newSession();
    const b = await newSession();
    expect((await lock(a, seatId)).status).toBe(200);

    // 把锁的过期时间拨到过去（模拟 TTL 120s 走尽）：台账必须允许他人重抢。
    await exec(
      `UPDATE seat_locks SET expires_at = now() - interval '5 seconds'
        WHERE show_id = $1 AND seat_id = $2`,
      [SHOW_ID, seatId],
    );
    const rb = await lock(b, seatId);
    expect(rb.status).toBe(200);

    // 重抢后台账只剩一条活跃锁，且归属新会话 B。
    const locks = (await activeLocks(SHOW_ID)).filter((l) => l.seat_id === seatId);
    expect(locks).toHaveLength(1);
    expect(locks[0].locked_by).toBe(sessionIdOf(b));
  });

  it("l4 已锁座不可重复锁", async () => {
    const seatId = await seatIdByLabel("D-4");
    const a = await newSession();
    const b = await newSession();
    expect((await lock(a, seatId)).status).toBe(200);

    // 顺序第二次锁（非并发）：仍须 409，台账不被失败请求污染。
    const rb = await lock(b, seatId);
    expect(rb.status).toBe(409);
    expect(errorCode(rb)).toBe("SEAT_TAKEN");
    const locks = (await activeLocks(SHOW_ID)).filter((l) => l.seat_id === seatId);
    expect(locks).toHaveLength(1);
    expect(locks[0].locked_by).toBe(sessionIdOf(a));
  });

  it("l5 并发锁不同座都成功", async () => {
    const s1 = await seatIdByLabel("A-1");
    const s2 = await seatIdByLabel("A-2");
    const a = await newSession();
    const b = await newSession();
    // 不同座位的并发锁不得互相阻塞成假冲突。
    const [ra, rb] = await Promise.all([lock(a, s1), lock(b, s2)]);
    expect(ra.status).toBe(200);
    expect(rb.status).toBe(200);

    const row = await one(
      `SELECT string_agg(status, ',' ORDER BY id) AS s FROM seats WHERE id IN ($1, $2)`,
      [s1, s2],
    );
    expect(row!.s).toBe("locked,locked");
  });
});