import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import ConfirmButton from "./ConfirmButton";

// 订单确认页（参考解）：RSC 按 URL 参数（show + seats 座号）读订单内容。
// g2 判分：order-summary 含片名与座号，checkout-confirm 触发下单。
export const dynamic = "force-dynamic";

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
}

export default async function CheckoutPage({ searchParams }: Props) {
  const sp = await searchParams;
  const showId = Number(first(sp.show));
  const labels = first(sp.seats)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!Number.isInteger(showId) || showId < 1 || labels.length === 0) notFound();

  const showR = await db().query(
    `SELECT id, title, base_price_cents FROM shows WHERE id = $1`,
    [showId],
  );
  if (!showR.rowCount) notFound();
  const show = showR.rows[0];

  const seatsR = await db().query(
    `SELECT id, seat_label FROM seats
      WHERE show_id = $1 AND seat_label = ANY($2::text[])
      ORDER BY row_label ASC, col_num ASC`,
    [showId, labels],
  );
  if (seatsR.rowCount !== labels.length) notFound();

  const seatIds = seatsR.rows.map((r) => Number(r.id));
  const seatLabels = seatsR.rows.map((r) => String(r.seat_label));
  const amountCents = seatIds.length * Number(show.base_price_cents);

  return (
    <main className="page-main">
      <h1>确认订单</h1>
      <div className="error-box" data-testid="order-summary">
        <p style={{ fontSize: 17, fontWeight: 600 }}>{show.title}</p>
        <p>座位：{seatLabels.join("、")}</p>
        <p>
          共 {seatIds.length} 座 · 合计 ¥{(amountCents / 100).toFixed(2)}
        </p>
      </div>
      <div style={{ marginTop: 16 }}>
        <ConfirmButton showId={showId} seatIds={seatIds} seatLabels={seatLabels} />
      </div>
    </main>
  );
}