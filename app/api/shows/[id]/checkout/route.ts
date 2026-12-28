import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";

// 基线（main）结账接口：不校验锁归属，直接把座位置为 sold。
// 契约要求只有持有效锁的会话能结账（g2 的完整闭环由参考解实现）。
interface Ctx {
  params: Promise<{ id: string }>;
}

export async function POST(req: Request, { params }: Ctx) {
  const sessionId = await requireSession(req.headers.get("cookie"));
  if (!sessionId) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "需要会话" } },
      { status: 401 },
    );
  }
  const { id } = await params;
  const showId = Number(id);
  let body: { seat_ids?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: { code: "VALIDATION", message: "请求体不是 JSON", field: "seat_ids" } },
      { status: 422 },
    );
  }
  const seatIds = body.seat_ids;
  if (!Array.isArray(seatIds) || seatIds.length === 0 || !seatIds.every((s) => Number.isInteger(s))) {
    return NextResponse.json(
      { error: { code: "VALIDATION", message: "seat_ids 非法", field: "seat_ids" } },
      { status: 422 },
    );
  }
  const showR = await db().query(`SELECT base_price_cents FROM shows WHERE id = $1`, [showId]);
  if (!showR.rowCount) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "场次不存在" } },
      { status: 404 },
    );
  }
  const seatsR = await db().query(
    `SELECT id, seat_label FROM seats WHERE show_id = $1 AND id = ANY($2::bigint[]) ORDER BY row_label, col_num`,
    [showId, seatIds],
  );
  if (seatsR.rowCount !== seatIds.length) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "座位不存在" } },
      { status: 404 },
    );
  }
  await db().query(`UPDATE seats SET status = 'sold' WHERE show_id = $1 AND id = ANY($2::bigint[])`, [
    showId,
    seatIds,
  ]);
  const amountCents = seatsR.rowCount * Number(showR.rows[0].base_price_cents);
  return NextResponse.json({
    order: {
      show_id: showId,
      seat_labels: seatsR.rows.map((s) => s.seat_label),
      amount_cents: amountCents,
      pay_url: `/pay?show=${showId}`,
    },
  });
}