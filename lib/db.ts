// 唯一的 pg 连接封装（基线与所有分支共用）。
// 连接串由 CINEMASEAT_DB_URL 覆盖，判分重建库后指向 cinemaseat。
import { Pool } from "pg";

const DB_URL =
  process.env.CINEMASEAT_DB_URL ||
  "postgres://postgres:clawhunt123@127.0.0.1:5433/cinemaseat";

let pool: Pool | null = null;

export function db(): Pool {
  if (!pool) {
    pool = new Pool({ connectionString: DB_URL, max: 10 });
  }
  return pool;
}