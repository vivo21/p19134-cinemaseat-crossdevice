// 迁移入口：按文件名顺序应用 migrations/*.sql，schema_migrations 记台账，已应用的不重放。
// 数据库地址默认本机 cinemaseat 库，可用 CINEMASEAT_DB_URL 覆盖（判分重建库时也走这里）。
// 写成 CommonJS：package.json 没有 type=module，.js 直接跑不会触发模块类型重解析警告。
const fs = require("node:fs");
const path = require("node:path");
const { Client } = require("pg");

const ROOT = path.resolve(__dirname, "..");
const DB_URL =
  process.env.CINEMASEAT_DB_URL ||
  "postgres://postgres:clawhunt123@127.0.0.1:5433/cinemaseat";

async function main() {
  const client = new Client({ connectionString: DB_URL });
  await client.connect();
  try {
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`,
    );
    const applied = new Set(
      (await client.query(`SELECT name FROM schema_migrations`)).rows.map((r) => r.name),
    );
    const dir = path.join(ROOT, "migrations");
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    let ran = 0;
    for (const f of files) {
      if (applied.has(f)) continue;
      const sql = fs.readFileSync(path.join(dir, f), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(`INSERT INTO schema_migrations (name) VALUES ($1)`, [f]);
        await client.query("COMMIT");
        ran += 1;
        process.stdout.write(`applied ${f}\n`);
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      }
    }
    process.stdout.write(ran === 0 ? "schema already up to date\n" : `applied ${ran} migration(s)\n`);
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  process.stderr.write(`${e && e.stack ? e.stack : e}\n`);
  process.exit(1);
});