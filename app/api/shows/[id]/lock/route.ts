import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";
import { ERR, LOCK_TTL_SECONDS } from "@/lib/domain";

// 锁座（参考解）：seat_locks 台账的 UNIQUE(show_id, seat_id) 是并发防线。
// INSERT ... ON CONFLICT DO UPDATE 只在「锁已过期」或「本就属于同一会话」时接管该行；
// 条件不满足则 0 行受影响 → 409 SEAT_TAKEN。同座并发请求由数据库串行化，
// 不存在「两个请求都成功」的窗口（对照基线的无守卫 UPDATE）。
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

  const seatR = await db().query(
    `SELECT id, seat_label, status FROM seats WHERE id = $1 AND show_id = $2`,
    [seatId, showId],
  );
  if (!seatR.rowCount) {
    return jsonError(404, ERR.NOT_FOUND, "座位不存在");
  }
  if (seatR.rows[0].status === "sold") {
    return jsonError(409, ERR.SEAT_TAKEN, `座位 ${seatR.rows[0].seat_label} 已售出`);
  }

  // 台账接管：过期可抢、本人可续；他人未过期锁 → 0 行 → 409。
  const lockR = await db().query(
    `INSERT INTO seat_locks (show_id, seat_id, locked_by, created_at, expires_at)
     VALUES ($1, $2, $3, now(), now() + ($4::int * interval '1 second'))
     ON CONFLICT (show_id, seat_id) DO UPDATE
       SET locked_by = excluded.locked_by,
           expires_at = excluded.expires_at
       WHERE seat_locks.expires_at <= now()
          OR seat_locks.locked_by = excluded.locked_by
     RETURNING expires_at`,
    [showId, seatId, sessionId, LOCK_TTL_SECONDS],
  );
  if (!lockR.rowCount) {
    return jsonError(409, ERR.SEAT_TAKEN, `座位 ${seatR.rows[0].seat_label} 已被占`);
  }
  // seats.status 仅作展示态双写（l1 断言），存活判定一律以台账 expires_at 为准。
  await db().query(`UPDATE seats SET status = 'locked' WHERE id = $1`, [seatId]);
  return NextResponse.json({
    ok: true,
    seat_id: Number(seatId),
    expires_at: new Date(lockR.rows[0].expires_at as Date).toISOString(),
  });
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

  // 只取消自己持有的锁；他人锁不可被取消（0 行 → 404）。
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