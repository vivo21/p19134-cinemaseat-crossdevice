import { NextResponse } from "next/server";
import { db } from "@/lib/db";

// 基线（main）座位数据接口：无故障接缝、无锁台账——state 只看 seats.status。
// 响应形状与契约一致（判分读它渲染基线页面），但锁的语义是缺失的。
interface Ctx {
  params: Promise<{ id: string }>;
}

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const n = Number(id);
  if (!Number.isInteger(n) || n < 1) {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "场次不存在" } }, { status: 404 });
  }
  const showR = await db().query(
    `SELECT id, title, start_time, base_price_cents, seat_cols FROM shows WHERE id = $1`,
    [n],
  );
  if (!showR.rowCount) {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "场次不存在" } }, { status: 404 });
  }
  const show = showR.rows[0];
  const seatsR = await db().query(
    `SELECT id, seat_label, row_label, col_num, status
       FROM seats WHERE show_id = $1 ORDER BY row_label ASC, col_num ASC`,
    [n],
  );
  return NextResponse.json({
    show: {
      id: Number(show.id),
      title: show.title,
      start_time: new Date(show.start_time).toISOString(),
      base_price_cents: Number(show.base_price_cents),
      seat_cols: Number(show.seat_cols),
    },
    seats: seatsR.rows.map((s) => ({
      id: Number(s.id),
      seat_label: s.seat_label,
      row_label: s.row_label,
      col_num: Number(s.col_num),
      state: s.status,
    })),
  });
}