// 桩支付页（参考解）：本地回环的支付过渡页——g2 只断言支付链接可达且落在此页。
// 生产环境由 lib/pay.ts 换成真实支付网关，此页随之下线。
export default async function PayStubPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const show = Array.isArray(sp.show) ? (sp.show[0] ?? "") : (sp.show ?? "");
  const seats = Array.isArray(sp.seats) ? (sp.seats[0] ?? "") : (sp.seats ?? "");

  return (
    <main className="page-main">
      <div data-testid="pay-stub">
        <h1>支付（桩）</h1>
        <p>这是本地回环的支付过渡页，未接入真实网关。</p>
        <p style={{ color: "var(--muted)" }}>
          场次 #{show} · 座位 {decodeURIComponent(seats)}
        </p>
      </div>
    </main>
  );
}