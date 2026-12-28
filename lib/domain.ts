// 领域纯函数与常量（基线与所有分支逐字节共用）：
// 这里只放与「布局/锁机制」无关的稳定部分——座位命名、场次时间展示、锁 TTL、分页大小。
// formatShowStart 用纯算术做东八区换算（中国时区无夏令时），不依赖 ICU 与运行机器时区，
// 保证服务端首屏与客户端水合渲染出同一个字符串。
export const ROW_LABELS = ["A", "B", "C", "D"] as const;
export type RowLabel = (typeof ROW_LABELS)[number];

// 影厅座位列数按厅序取 4/5/6（seed 与判分 oracle 共用同一张表）。
export const HALL_COL_CYCLE = [4, 5, 6] as const;

export const LOCK_TTL_SECONDS = 120;
export const SHOWS_PAGE_SIZE = 12;

export function seatLabel(row: RowLabel | string, col: number): string {
  return `${row}-${col}`;
}

const pad2 = (n: number): string => String(n).padStart(2, "0");

// ISO 时间 → 「YYYY-MM-DD HH:mm」（东八区）。同一输入在任何机器输出相同字符串。
export function formatShowStart(iso: string): string {
  const t = new Date(new Date(iso).getTime() + 8 * 3600_000);
  return (
    `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())} ` +
    `${pad2(t.getUTCHours())}:${pad2(t.getUTCMinutes())}`
  );
}

// 错误码常量（契约 §3.4）：判分直接读这些字符串。
export const ERR = {
  UNAUTHENTICATED: "UNAUTHENTICATED",
  VALIDATION: "VALIDATION",
  NOT_FOUND: "NOT_FOUND",
  SEAT_TAKEN: "SEAT_TAKEN",
  SEAT_NOT_LOCKED_BY_YOU: "SEAT_NOT_LOCKED_BY_YOU",
  SEAT_SOURCE_UNAVAILABLE: "SEAT_SOURCE_UNAVAILABLE",
} as const;