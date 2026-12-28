import crypto from "node:crypto";
import { db } from "@/lib/db";
import { NextResponse } from "next/server";

// 匿名会话（六分支共用）：锁座与结账要区分会话归属（两人抢座）。
// POST /api/session → 200 { session: { id } }，并下发 cs_session HttpOnly cookie。
export async function POST() {
  const id = `cs_${crypto.randomUUID()}`;
  await db().query(`INSERT INTO sessions (id, created_at) VALUES ($1, now())`, [id]);
  const res = NextResponse.json({ session: { id } });
  res.headers.set(
    "set-cookie",
    `cs_session=${id}; HttpOnly; Path=/; SameSite=Lax`,
  );
  return res;
}