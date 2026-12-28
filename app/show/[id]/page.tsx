import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";

// 旧桌面路径（参考解）：/show/[id] 统一重定向到选座深链 /show/[id]/seat。
// g1 的宽容契约：旧路径最终 200 且落在 /show/21 或 /show/21/seat 都算可用。
export const dynamic = "force-dynamic";

interface ShowPageProps {
  params: Promise<{ id: string }>;
}

export default async function ShowPage({ params }: ShowPageProps) {
  const { id } = await params;
  const n = Number(id);
  if (!Number.isInteger(n) || n < 1) notFound();

  const r = await db().query(`SELECT 1 FROM shows WHERE id = $1`, [n]);
  if (!r.rowCount) notFound();

  redirect(`/show/${n}/seat`);
}