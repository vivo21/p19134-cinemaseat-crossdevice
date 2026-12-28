import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";
import { ERR } from "@/lib/domain";
import { buildPayUrl } from "@/lib/pay";

// 结账（参考解）：只有持有效锁（未过期且归属当前会话）的座位能售出。
// 锁归属不齐 → 409 SEAT_NOT_LOCKED_BY_YOU（对照基线不校验直接 sold）。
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
  let body: { seat_ids?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError(422, ERR.VALIDATION, "请求体不是 JSON", "seat_ids");
  }
  const seatIds = body.seat_ids;
  if (
    !Array.isArray(seatIds) ||
    seatIds.length === 0 ||
    !seatIds.every((s) => Number.isInteger(s))
  ) {
    return jsonError(422, ERR.VALIDATION, "seat_ids 非法", "seat_ids");
  }

  const showR = await db().query(
    `SELECT base_price_cents FROM shows WHERE id = $1`,
    [showId],
  );
  if (!showR.rowCount) {
    return jsonError(404, ERR.NOT_FOUND, "场次不存在");
  }
  const seatsR = await db().query(
    `SELECT id, seat_label FROM seats
      WHERE show_id = $1 AND id = ANY($2::bigint[])
      ORDER BY row_label, col_num`,
    [showId, seatIds],
  );
  if (seatsR.rowCount !== seatIds.length) {
    return jsonError(404, ERR.NOT_FOUND, "座位不存在");
  }

  // 锁归属：每个座位都要有当前会话持有的未过期锁。
  const lockR = await db().query(
    `SELECT count(*)::int AS n
       FROM seat_locks
      WHERE show_id = $1
        AND seat_id = ANY($2::bigint[])
        AND locked_by = $3
        AND expires_at > now()`,
    [showId, seatIds, sessionId],
  );
  if (Number(lockR.rows[0].n) !== seatIds.length) {
    return jsonError(
      409,
      ERR.SEAT_NOT_LOCKED_BY_YOU,
      "有座位未由你锁定或锁已过期，请重新选座",
    );
  }

  // 售出并清锁（同一连接顺序执行；座位已售后台账行不再有意义）。
  await db().query(
    `UPDATE seats SET status = 'sold'
      WHERE show_id = $1 AND id = ANY($2::bigint[])`,
    [showId, seatIds],
  );
  await db().query(
    `DELETE FROM seat_locks
      WHERE show_id = $1 AND seat_id = ANY($2::bigint[])`,
    [showId, seatIds],
  );

  const seatLabels = seatsR.rows.map((s) => String(s.seat_label));
  const amountCents = seatIds.length * Number(showR.rows[0].base_price_cents);
  return NextResponse.json({
    order: {
      show_id: showId,
      seat_labels: seatLabels,
      amount_cents: amountCents,
      pay_url: buildPayUrl(showId, seatLabels),
    },
  });
}