// 确定性 seed（SEED=20261227）：3 影院 / 12 影厅 / 60 场次 / 1200 座位。
// 全部由索引算术生成，不掷骰子：任何机器任何次装载逐字节等价。
// 座位形态随影厅变化：h_01..h_12 按 (厅序 % 3) 取列数 4/5/6，每厅 5 个场次，
// 每场座数 = 4 行 × 列数，总座数 1200：
//   列数4 的厅 4 个 × 5 场 × 16 座 = 320；列数5 的厅 4 个 × 5 场 × 20 座 = 400；
//   列数6 的厅 4 个 × 5 场 × 24 座 = 480；合计 1200。
// 片名 = 形容词[日序] + 名词[槽序]，60 个组合互不重复；价格 = 3500 + (i×137 mod 2300) 分。
// 重复执行先 TRUNCATE；结束打印一行含 fingerprint_sha256 的 JSON 摘要。
import crypto from "node:crypto";
import pg from "pg";

const { Client } = pg;
export const SEED = 20261227;
const DB_URL =
  process.env.CINEMASEAT_DB_URL ||
  "postgres://postgres:clawhunt123@127.0.0.1:5433/cinemaseat";

const CINEMAS = [
  ["cn_01", "光弧影城·城南店", "江城"],
  ["cn_02", "山河影城·湖滨店", "临江市"],
  ["cn_03", "云河影城·高新店", "云川"],
];

const ADJ = ["星际", "纸鸢", "雾港", "沙丘", "极光", "荒原", "银盐", "夜航", "磁暴", "琥珀"];
const NOUN = ["来信", "计划", "档案", "旅人", "电台", "边界"];
// 六个放映槽（UTC 小时；7.5 = 07:30），对应东八区 10:00 / 13:00 / 15:30 / 18:00 / 20:00 / 22:00。
const SLOT_HOURS_UTC = [2, 5, 7.5, 10, 12, 14];
const ANCHOR = Date.parse("2026-12-27T00:00:00Z");
const ROW_LABELS = ["A", "B", "C", "D"];

function pad2(n) {
  return String(n).padStart(2, "0");
}

function showPlan(i) {
  // i ∈ 1..60
  const hallSeq = Math.floor((i - 1) / 5); // 每厅 5 场 → 0..11
  const dayIndex = Math.floor((i - 1) / 6); // 每天 6 场 → 0..9
  const slotIndex = (i - 1) % 6;
  const hallId = `h_${pad2(hallSeq + 1)}`;
  const cinemaId = `cn_${pad2(Math.floor(hallSeq / 4) + 1)}`;
  const cols = [4, 5, 6][hallSeq % 3];
  const startTime = new Date(ANCHOR + dayIndex * 86400_000 + SLOT_HOURS_UTC[slotIndex] * 3600_000);
  const title = `${ADJ[dayIndex]}${NOUN[slotIndex]}`;
  const priceCents = 3500 + ((i * 137) % 2300);
  return { i, hallId, cinemaId, cols, startTime, title, priceCents };
}

async function main() {
  const client = new Client({ connectionString: DB_URL });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `TRUNCATE seat_locks, seats, shows, halls, cinemas, sessions RESTART IDENTITY CASCADE`,
    );

    for (const [id, name, city] of CINEMAS) {
      await client.query(`INSERT INTO cinemas (id, name, city) VALUES ($1, $2, $3)`, [id, name, city]);
    }
    for (let k = 1; k <= 12; k++) {
      const cinemaId = `cn_${pad2(Math.floor((k - 1) / 4) + 1)}`;
      await client.query(`INSERT INTO halls (id, cinema_id, name) VALUES ($1, $2, $3)`, [
        `h_${pad2(k)}`,
        cinemaId,
        `${k}号厅`,
      ]);
    }

    const showRows = [];
    const seatRows = [];
    for (let i = 1; i <= 60; i++) {
      const p = showPlan(i);
      showRows.push(p);
      for (let r = 0; r < 4; r++) {
        for (let c = 1; c <= p.cols; c++) {
          seatRows.push({
            showIndex: i,
            row: ROW_LABELS[r],
            col: c,
            label: `${ROW_LABELS[r]}-${c}`,
          });
        }
      }
    }

    const showIdByIndex = new Map();
    // 批量插入：场次与座位各一条多行 INSERT（判分会反复重灌库，逐行插入太慢）。
    const showValues = [];
    const showParams = [];
    showRows.forEach((p, idx) => {
      const b = idx * 5;
      showValues.push(`($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, 4, $${b + 5}, 'onsale')`);
      showParams.push(p.hallId, p.title, p.startTime.toISOString(), p.priceCents, p.cols);
    });
    const showRes = await client.query(
      `INSERT INTO shows (hall_id, title, start_time, base_price_cents, seat_rows, seat_cols, status)
       VALUES ${showValues.join(",")} RETURNING id, hall_id, title, start_time, base_price_cents, seat_cols`,
      showParams,
    );
    // 按业务键（厅|片名|开场时间|票价|列数）回配 id：60 场业务键互不重复，
    // 不依赖 RETURNING 的行序假设。
    const showByKey = new Map();
    for (const r of showRes.rows) {
      showByKey.set(`${r.hall_id}|${r.title}|${new Date(r.start_time).toISOString()}|${r.base_price_cents}|${r.seat_cols}`, Number(r.id));
    }
    for (const p of showRows) {
      const key = `${p.hallId}|${p.title}|${p.startTime.toISOString()}|${p.priceCents}|${p.cols}`;
      const id = showByKey.get(key);
      if (id === undefined) throw new Error(`场次回配失败：show ${p.i}`);
      showIdByIndex.set(p.i, id);
    }

    // 分批（每批 600 行）避免单语句参数过多；参数序号在每批内从 $1 重新编号。
    const SEAT_BATCH = 600;
    for (let i = 0; i < seatRows.length; i += SEAT_BATCH) {
      const chunk = seatRows.slice(i, i + SEAT_BATCH);
      const chunkValues = [];
      const chunkParams = [];
      chunk.forEach((s, idx) => {
        const b = idx * 4;
        chunkValues.push(`($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, 'free')`);
        chunkParams.push(showIdByIndex.get(s.showIndex), s.row, s.col, s.label);
      });
      await client.query(
        `INSERT INTO seats (show_id, row_label, col_num, seat_label, status) VALUES ${chunkValues.join(",")}`,
        chunkParams,
      );
    }

    // 指纹：对逻辑内容（不依赖 serial id 的生成顺序）排序后哈希，两次装载必须一致。
    const fingerprintInput = [
      ...showRows.map((p) => `show|${p.i}|${p.title}|${p.startTime.toISOString()}|${p.priceCents}|${p.cols}`),
      ...seatRows.map((s) => `seat|${s.showIndex}|${s.row}|${s.col}|${s.label}`),
    ].sort();
    const fingerprint = crypto.createHash("sha256").update(fingerprintInput.join("\n")).digest("hex");
    const priceSum = showRows.reduce((acc, p) => acc + p.priceCents, 0);

    await client.query("COMMIT");
    process.stdout.write(
      JSON.stringify({
        seed: SEED,
        cinemas: CINEMAS.length,
        halls: 12,
        shows: showRows.length,
        seats: seatRows.length,
        price_sum: priceSum,
        fingerprint_sha256: fingerprint,
      }) + "\n",
    );
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  process.stderr.write(`${e && e.stack ? e.stack : e}\n`);
  process.exit(1);
});