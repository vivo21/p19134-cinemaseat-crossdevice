// 会话读取（六分支共用）：从 Cookie 头解析 cs_session 并核对 sessions 表。
import { db } from "./db";

export function parseSessionCookie(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === "cs_session") return part.slice(idx + 1).trim();
  }
  return null;
}

// 返回会话 id；cookie 缺失或查无会话行返回 null（调用方回 401）。
export async function requireSession(header: string | null): Promise<string | null> {
  const id = parseSessionCookie(header);
  if (!id) return null;
  const r = await db().query(`SELECT 1 FROM sessions WHERE id = $1`, [id]);
  return r.rowCount ? id : null;
}