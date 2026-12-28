import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";

// 基线（main）锁座接口：无并发防线的「快速版」。
// 直接 UPDATE seats.status，不看当前状态、不写锁台账、不判过期——
// 两个请求同时锁同一座都会成功（l1/l2/l3/l4 的靶子）。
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
  let body: { seat_id?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: { code: "VALIDATION", message: "请求体不是 JSON", field: "seat_id" } },
      { status: 422 },
    );
  }
  const seatId = body.seat_id;
  if (!Number.isInteger(seatId) || (seatId as number) < 1) {
    return NextResponse.json(
      { error: { code: "VALIDATION", message: "seat_id 非法", field: "seat_id" } },
      { status: 422 },
    );
  }
  const seatR = await db().query(
    `SELECT id, seat_label FROM seats WHERE id = $1 AND show_id = $2`,
    [seatId, showId],
  );
  if (!seatR.rowCount) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "座位不存在" } },
      { status: 404 },
    );
  }
  // 无守卫更新：无论当前状态如何都置为 locked，且总是成功。
  await db().query(`UPDATE seats SET status = 'locked' WHERE id = $1`, [seatId]);
  return NextResponse.json({ ok: true });
}