import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ERR } from "@/lib/domain";
import { isSeatFault } from "@/lib/faults";

// 座位数据接口（参考解）：state 由锁台账派生——sold 是持久态，locked 取决于
// 是否存在未过期锁行，过期锁自动显示 free。故障接缝打开时回 503，
// 供判分确定性制造「座位源不可用」并验证重试界面。
interface Ctx {
  params: Promise<{ id: string }>;
}

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const n = Number(id);
  if (!Number.isInteger(n) || n < 1) {
    return NextResponse.json(
      { error: { code: ERR.NOT_FOUND, message: "场次不存在" } },
      { status: 404 },
    );
  }
  if (isSeatFault(n)) {
    return NextResponse.json(
      { error: { code: ERR.SEAT_SOURCE_UNAVAILABLE, message: "座位数据源暂不可用" } },
      { status: 503 },
    );
  }
  const showR = await db().query(
    `SELECT id, title, start_time, base_price_cents, seat_cols FROM shows WHERE id = $1`,
    [n],
  );
  if (!showR.rowCount) {
    return NextResponse.json(
      { error: { code: ERR.NOT_FOUND, message: "场次不存在" } },
      { status: 404 },
    );
  }
  const show = showR.rows[0];
  const seatsR = await db().query(
    `SELECT s.id, s.seat_label, s.row_label, s.col_num,
            CASE WHEN s.status = 'sold' THEN 'sold'
                 WHEN l.id IS NOT NULL THEN 'locked'
                 ELSE 'free' END AS state
       FROM seats s
       LEFT JOIN seat_locks l
         ON l.seat_id = s.id AND l.show_id = s.show_id AND l.expires_at > now()
      WHERE s.show_id = $1
      ORDER BY s.row_label ASC, s.col_num ASC`,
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
      state: s.state,
    })),
  });
}