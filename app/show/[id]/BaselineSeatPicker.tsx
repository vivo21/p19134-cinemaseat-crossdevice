"use client";

// 基线选座组件（桌面速成版，main 分支自有）——六项缺陷面都在这里：
// 1) 座位图容器固定 780px 宽，手机上整页横向滚动；
// 2) 只有 onClick，没有任何 Pointer Events 触控手势（无双指缩放、无长按）；
// 3) 锁座直接打 /api/shows/{id}/lock，服务端无并发防线（客户端内存判断选中态）；
// 4) 座位数据 useEffect 后才渲染，首屏 HTML 无座位节点；
// 5) 座位是裸 button + onClick，无 roving tabindex、无方向键移动；
// 6) 结账跳旧入口 /pay（站点没有这个路由）。
import { useEffect, useState } from "react";

interface Seat {
  id: number;
  seat_label: string;
  row_label: string;
  col_num: number;
  state: string;
}

interface Props {
  showId: number;
  cols: number;
  priceCents: number;
}

export default function BaselineSeatPicker({ showId, cols, priceCents }: Props) {
  const [seats, setSeats] = useState<Seat[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`/api/shows/${showId}/seats`)
      .then((r) => r.json())
      .then((d) => {
        if (alive) setSeats(d.seats as Seat[]);
      })
      .catch(() => {
        if (alive) setError(true);
      });
    return () => {
      alive = false;
    };
  }, [showId]);

  const toggle = async (seat: Seat) => {
    if (seat.state !== "free") return;
    const next = new Set(selected);
    if (next.has(seat.id)) {
      next.delete(seat.id);
      setSelected(next);
      return;
    }
    // 基线锁座：只打接口、不看结果里的冲突（服务端也没有冲突可言）。
    const r = await fetch(`/api/shows/${showId}/lock`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ seat_id: seat.id }),
    });
    if (r.ok) {
      next.add(seat.id);
      setSelected(next);
    }
  };

  if (error) return <p>座位加载失败</p>;
  if (!seats) return <p>座位加载中…</p>;

  const count = selected.size;
  const amount = (count * priceCents) / 100;

  return (
    <div>
      <div style={{ display: "flex", gap: 24, alignItems: "flex-start" }}>
        <div style={{ width: 780, flex: "0 0 780px" }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: `repeat(${cols}, 56px)`,
              gap: 10,
              justifyContent: "center",
            }}
          >
            {seats.map((s) => (
              <button
                key={s.id}
                type="button"
                className="legacy-seat"
                data-testid={`seat-${s.seat_label}`}
                data-state={selected.has(s.id) ? "selected" : s.state}
                aria-pressed={selected.has(s.id)}
                onClick={() => toggle(s)}
                style={{
                  height: 44,
                  borderRadius: 8,
                  border: "1px solid #2a2f3a",
                  background: selected.has(s.id) ? "#e5484d" : "#232834",
                  color: "#e8eaf0",
                }}
              >
                {s.seat_label}
              </button>
            ))}
          </div>
          <p style={{ textAlign: "center", color: "#9aa3b2", marginTop: 12 }}>银幕中央</p>
        </div>
        <aside style={{ flex: "0 0 220px", color: "#9aa3b2", fontSize: 13 }}>
          <p>图例：灰=可选，红=已选，黄=他人锁定，暗红=已售</p>
          <p>已选 {count} 座，合计 ¥{amount.toFixed(2)}</p>
        </aside>
      </div>
      <p style={{ marginTop: 16 }}>
        <a href="/pay" style={{ color: "#e5484d" }}>
          去结账
        </a>
      </p>
    </div>
  );
}