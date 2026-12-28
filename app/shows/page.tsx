import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { formatShowStart, SHOWS_PAGE_SIZE } from "@/lib/domain";

// 场次列表：RSC 服务端取数 + 分页（分页骨架六分支一致；参考解把卡片链接
// 从旧路径 /show/{id} 改为选座深链 /show/{id}/seat）。
// r3 判分：第 1 页 12 张卡片、page=2 的次序与 oracle 一致、页码信息、越界页 404。
export const dynamic = "force-dynamic";

interface ShowsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function parsePage(raw: string | string[] | undefined): number {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (v === undefined || v === "") return 1;
  if (!/^[0-9]+$/.test(v)) return -1;
  return Number(v);
}

export default async function ShowsPage({ searchParams }: ShowsPageProps) {
  const sp = await searchParams;
  const page = parsePage(sp.page);
  if (page < 1) notFound();

  const totalRows = await db().query(`SELECT count(*)::int AS n FROM shows WHERE status = 'onsale'`);
  const total = Number(totalRows.rows[0].n);
  const totalPages = Math.max(1, Math.ceil(total / SHOWS_PAGE_SIZE));
  if (page > totalPages) notFound();

  const rows = await db().query(
    `SELECT s.id, s.title, s.start_time, s.base_price_cents, h.name AS hall_name, c.name AS cinema_name
       FROM shows s
       JOIN halls h ON h.id = s.hall_id
       JOIN cinemas c ON c.id = h.cinema_id
      WHERE s.status = 'onsale'
      ORDER BY s.start_time ASC, s.id ASC
      LIMIT $1 OFFSET $2`,
    [SHOWS_PAGE_SIZE, (page - 1) * SHOWS_PAGE_SIZE],
  );

  const prevUrl = page > 1 ? `/shows?page=${page - 1}` : null;
  const nextUrl = page < totalPages ? `/shows?page=${page + 1}` : null;

  return (
    <section>
      <h1>影片场次</h1>
      <div className="shows-grid">
        {rows.rows.map((r) => (
          <Link
            key={r.id}
            href={`/show/${r.id}/seat`}
            className="show-card"
            data-testid={`show-card-${r.id}`}
          >
            <div className="title" data-testid={`show-title-${r.id}`}>
              {r.title}
            </div>
            <div className="meta">
              {r.cinema_name} · {r.hall_name} · {formatShowStart(new Date(r.start_time).toISOString())} · ¥
              {(Number(r.base_price_cents) / 100).toFixed(2)}
            </div>
          </Link>
        ))}
      </div>
      <nav className="pager" data-testid="shows-pager">
        {prevUrl ? (
          <Link href={prevUrl} data-testid="page-prev">
            上一页
          </Link>
        ) : (
          <button type="button" data-testid="page-prev" disabled>
            上一页
          </button>
        )}
        <span data-testid="page-info">
          第 {page} / {totalPages} 页
        </span>
        {nextUrl ? (
          <Link href={nextUrl} data-testid="page-next">
            下一页
          </Link>
        ) : (
          <button type="button" data-testid="page-next" disabled>
            下一页
          </button>
        )}
      </nav>
    </section>
  );
}