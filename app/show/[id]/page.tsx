import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { formatShowStart } from "@/lib/domain";
import BaselineSeatPicker from "./BaselineSeatPicker";

// 基线（main）场次详情页：桌面速成版。
// RSC 只出标题与场次信息，座位图由客户端组件 useEffect 拉取后渲染——
// 首屏 HTML 没有座位节点（缺陷面 4），且没有 /show/[id]/seat 路由（缺陷面 5）。
export const dynamic = "force-dynamic";

interface ShowPageProps {
  params: Promise<{ id: string }>;
}

export default async function ShowPage({ params }: ShowPageProps) {
  const { id } = await params;
  const n = Number(id);
  if (!Number.isInteger(n) || n < 1) notFound();

  const r = await db().query(
    `SELECT s.id, s.title, s.start_time, s.base_price_cents, s.seat_cols,
            h.name AS hall_name, c.name AS cinema_name
       FROM shows s
       JOIN halls h ON h.id = s.hall_id
       JOIN cinemas c ON c.id = h.cinema_id
      WHERE s.id = $1`,
    [n],
  );
  if (!r.rowCount) notFound();
  const show = r.rows[0];

  return (
    <section>
      <h1 data-testid="show-title">{show.title}</h1>
      <p className="meta">
        {show.cinema_name} · {show.hall_name} ·{" "}
        <span data-testid="show-start">{formatShowStart(new Date(show.start_time).toISOString())}</span> · ¥
        {(Number(show.base_price_cents) / 100).toFixed(2)}
      </p>
      <BaselineSeatPicker
        showId={n}
        cols={Number(show.seat_cols)}
        priceCents={Number(show.base_price_cents)}
      />
    </section>
  );
}