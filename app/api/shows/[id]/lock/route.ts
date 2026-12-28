import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";
import { ERR, LOCK_TTL_SECONDS } from "@/lib/domain";

// 锁座（第二实现 alt-ref）：事务内 SELECT ... FOR UPDATE 悲观锁。
// 与参考解的 ON CONFLICT 乐观接管相对照——这里先对座位行加排他锁把同座并发
// 串行化，再在临界区内查台账判定（过期可抢、本人可续、他人未过期回 409）。
// 判分契约与参考解完全一致（l1–l5 同跑全过），只是并发控制机制不同。
interface Ctx {
  params: Promise<{ id: string }>;
}

function jsonError(status: number, code: string, message: string, field?: string) {
  return NextResponse.json(
    { error: { code, message, ...(field ? { field } : {}) } },
    { status },
  );
}

export async function POST(req: Request, { params }: Ctx) {
  const sessionId = await requireSession(req.headers.get("cookie"));
  if (!sessionId) {
    return jsonError(401, ERR.UNAUTHENTICATED, "需要会话");
  }
  const { id } = await params;
  const showId = Number(id);
  if (!Number.isInteger(showId) || showId < 1) {
    return jsonError(404, ERR.NOT_FOUND, "场次不存在");
  }
  let body: { seat_id?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError(422, ERR.VALIDATION, "请求体不是 JSON", "seat_id");
  }
  const seatId = body.seat_id;
  if (!Number.isInteger(seatId) || (seatId as number) < 1) {
    return jsonError(422, ERR.VALIDATION, "seat_id 非法", "seat_id");
  }

  // 独占一条连接跑事务：FOR UPDATE 必须与后续判定同连接，否则锁不住。
  const client = await db().connect();
  try {
    await client.query("BEGIN");

    // 座位行排他锁：同座的并发事务在这里串行排队。
    const seatR = await client.query(
      `SELECT id, seat_label, status FROM seats WHERE id = $1 AND show_id = $2 FOR UPDATE`,
      [seatId, showId],
    );
    if (!seatR.rowCount) {
      await client.query("ROLLBACK");
      return jsonError(404, ERR.NOT_FOUND, "座位不存在");
    }
    if (seatR.rows[0].status === "sold") {
      await client.query("ROLLBACK");
      return jsonError(409, ERR.SEAT_TAKEN, `座位 ${seatR.rows[0].seat_label} 已售出`);
    }

    // 临界区内查台账：过期与否交由数据库时钟判定（expires_at <= now()）。
    const lockR = await client.query(
      `SELECT locked_by, (expires_at <= now()) AS expired
         FROM seat_locks WHERE show_id = $1 AND seat_id = $2`,
      [showId, seatId],
    );
    if (lockR.rowCount) {
      const { locked_by, expired } = lockR.rows[0];
      if (!expired && locked_by !== sessionId) {
        await client.query("ROLLBACK");
        return jsonError(409, ERR.SEAT_TAKEN, `座位 ${seatR.rows[0].seat_label} 已被占`);
      }
    }

    // 接管/新建锁行（临界区内已排除他人有效锁，冲突接管安全）。
    await client.query(
      `INSERT INTO seat_locks (show_id, seat_id, locked_by, created_at, expires_at)
       VALUES ($1, $2, $3, now(), now() + ($4::int * interval '1 second'))
       ON CONFLICT (show_id, seat_id)
       DO UPDATE SET locked_by = excluded.locked_by, expires_at = excluded.expires_at`,
      [showId, seatId, sessionId, LOCK_TTL_SECONDS],
    );
    await client.query(`UPDATE seats SET status = 'locked' WHERE id = $1`, [seatId]);
    await client.query("COMMIT");

    const lockRow = await db().query(
      `SELECT expires_at FROM seat_locks WHERE show_id = $1 AND seat_id = $2`,
      [showId, seatId],
    );
    return NextResponse.json({
      ok: true,
      seat_id: Number(seatId),
      expires_at: new Date(lockRow.rows[0].expires_at as Date).toISOString(),
    });
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  const sessionId = await requireSession(req.headers.get("cookie"));
  if (!sessionId) {
    return jsonError(401, ERR.UNAUTHENTICATED, "需要会话");
  }
  const { id } = await params;
  const showId = Number(id);
  let body: { seat_id?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError(422, ERR.VALIDATION, "请求体不是 JSON", "seat_id");
  }
  const seatId = body.seat_id;
  if (!Number.isInteger(seatId) || (seatId as number) < 1) {
    return jsonError(422, ERR.VALIDATION, "seat_id 非法", "seat_id");
  }

  const delR = await db().query(
    `DELETE FROM seat_locks
      WHERE show_id = $1 AND seat_id = $2 AND locked_by = $3
      RETURNING seat_id`,
    [showId, seatId, sessionId],
  );
  if (!delR.rowCount) {
    return jsonError(404, ERR.NOT_FOUND, "没有你可取消的锁");
  }
  await db().query(
    `UPDATE seats SET status = 'free'
      WHERE id = $1
        AND status <> 'sold'
        AND NOT EXISTS (
          SELECT 1 FROM seat_locks
           WHERE show_id = $2 AND seat_id = $1 AND expires_at > now()
        )`,
    [seatId, showId],
  );
  return NextResponse.json({ ok: true, seat_id: Number(seatId) });
}