import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { formatShowStart } from "@/lib/domain";
import SeatMap, { type SeatData } from "./SeatMap";
import "./seat.css";

// 选座深链页（参考解）：RSC 服务端读场次与全部座位，作为首屏 props 传给 SeatMap——
// 首屏 HTML 自带座位节点（h1），不依赖客户端 useEffect 二次请求；
// 时间用共享 formatShowStart（东八区纯算术），服务端与水合渲染同一字符串（h4/h5）。
export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
}

export default async function SeatPage({ params }: Props) {
  const { id } = await params;
  const showId = Number(id);
  if (!Number.isInteger(showId) || showId < 1) notFound();

  const showR = await db().query(
    `SELECT id, title, start_time, base_price_cents, seat_cols
       FROM shows WHERE id = $1`,
    [showId],
  );
  if (!showR.rowCount) notFound();
  const show = showR.rows[0];

  // state 由锁台账派生：sold 持久、locked 看未过期锁行、过期即 free（与 seats API 同口径）。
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
    [showId],
  );

  const startIso = new Date(show.start_time as Date).toISOString();
  const seatData: SeatData[] = seatsR.rows.map((r) => ({
    id: Number(r.id),
    seat_label: String(r.seat_label),
    row_label: String(r.row_label),
    col_num: Number(r.col_num),
    state: String(r.state),
  }));

  return (
    <main className="page-main">
      <h1 data-testid="show-title">{show.title}</h1>
      <p className="show-meta">
        <span data-testid="show-start">{formatShowStart(startIso)}</span>
        {" · ¥"}
        {(Number(show.base_price_cents) / 100).toFixed(2)}
        {" · "}
        {seatData.length} 座
      </p>
      <SeatMap
        showId={showId}
        seatCols={Number(show.seat_cols)}
        priceCents={Number(show.base_price_cents)}
        seats={seatData}
      />
    </main>
  );
}