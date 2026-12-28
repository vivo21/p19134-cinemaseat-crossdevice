import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { buildPayUrl } from "@/lib/pay";

// 下单完成页（参考解）：g2 判分锚点——checkout-done 标记 + pay-link 指向桩支付页。
// 支付链接由 lib/pay.ts 构造（桩替换点：生产换真实网关，判分指本地回环）。
export const dynamic = "force-dynamic";

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
}

export default async function CheckoutDonePage({ searchParams }: Props) {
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
  const amountCents = labels.length * Number(show.base_price_cents);

  return (
    <main className="page-main">
      <div data-testid="checkout-done">
        <h1>下单成功</h1>
        <div className="error-box">
          <p style={{ fontSize: 17, fontWeight: 600 }}>{show.title}</p>
          <p>座位：{labels.join("、")}</p>
          <p>
            共 {labels.length} 座 · 应付 ¥{(amountCents / 100).toFixed(2)}
          </p>
        </div>
        <p style={{ marginTop: 16 }}>
          <a className="checkout-button" data-testid="pay-link" href={buildPayUrl(showId, labels)}>
            去支付
          </a>
        </p>
      </div>
    </main>
  );
}