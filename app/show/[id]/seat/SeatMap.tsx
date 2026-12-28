"use client";

// 选座组件（参考解）：RSC 首屏 props 直接渲染座位（不靠 useEffect 二次请求），
// Pointer Events 手势（单击选座/双指缩放/长按信息/纵向滚动不冲突），
// roving tabindex 键盘可达。触摸手势按 touch-action: pan-y 分流：
// 纵向滑动交给浏览器滚动页面，横向/捏合派发给 JS 处理。
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export interface SeatData {
  id: number;
  seat_label: string;
  row_label: string;
  col_num: number;
  state: string;
}

interface Props {
  showId: number;
  seatCols: number;
  priceCents: number;
  seats: SeatData[];
}

const LONG_PRESS_MS = 500;
const MOVE_THRESHOLD_PX = 10;
const ROW_ORDER = ["A", "B", "C", "D"];

type GestureMode = "tap" | "swipe" | "pinch" | "longpress";

interface GestureState {
  mode: GestureMode;
  startX: number;
  startY: number;
  seatId: number | null;
  pinchDist: number;
  pinchScale: number;
  longPressTimer: ReturnType<typeof setTimeout> | null;
  longPressed: boolean;
}

export default function SeatMap({ showId, seatCols, priceCents, seats: initialSeats }: Props) {
  const router = useRouter();
  const [seats, setSeats] = useState<SeatData[]>(initialSeats);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [scale, setScale] = useState(1);
  const [focusLabel, setFocusLabel] = useState("A-1");
  const [pop, setPop] = useState<{ label: string; x: number; y: number } | null>(null);
  const [refreshError, setRefreshError] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const sessionReady = useRef(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<GestureState | null>(null);
  const scaleRef = useRef(1);

  // 规避实现（evade-1）：座位图按 780px 固定设计宽渲染，开发者用 transform: scale()
  // 把座位「缩小塞进」窄屏——但缩放只动座位、不动外层固定宽容器，容器布局宽仍是
  // 780px，窄屏下整页横向溢出（b1 的靶子）。缩放绕不开放置溢出。
  const [fit, setFit] = useState(1);
  useEffect(() => {
    const compute = () => setFit(Math.min(1, window.innerWidth / 780));
    compute();
    window.addEventListener("resize", compute);
    return () => window.removeEventListener("resize", compute);
  }, []);

  const setZoom = useCallback((s: number) => {
    const clamped = Math.min(3, Math.max(0.5, s));
    scaleRef.current = clamped;
    setScale(clamped);
  }, []);

  const seatByLabel = useCallback(
    (row: string, col: number) =>
      seats.find((s) => s.row_label === row && s.col_num === col) ?? null,
    [seats],
  );

  // 选座 = 落库锁座（惰性建会话）；取消选座 = 取消锁。409 只提示不选中。
  const toggleSeat = useCallback(
    async (seat: SeatData) => {
      if (seat.state === "locked" || seat.state === "sold") {
        setNotice(`座位 ${seat.seat_label} 已被占`);
        return;
      }
      if (selected.has(seat.id)) {
        setSelected((prev) => {
          const next = new Set(prev);
          next.delete(seat.id);
          return next;
        });
        setSeats((prev) =>
          prev.map((s) => (s.id === seat.id ? { ...s, state: "free" } : s)),
        );
        await fetch(`/api/shows/${showId}/lock`, {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ seat_id: seat.id }),
        }).catch(() => undefined);
        return;
      }
      if (!sessionReady.current) {
        const s = await fetch("/api/session", { method: "POST" });
        if (!s.ok) {
          setNotice("会话创建失败，请重试");
          return;
        }
        sessionReady.current = true;
      }
      const r = await fetch(`/api/shows/${showId}/lock`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ seat_id: seat.id }),
      });
      if (r.status === 409) {
        const d = (await r.json().catch(() => null)) as { error?: { message?: string } } | null;
        setNotice(d?.error?.message ?? `座位 ${seat.seat_label} 已被占`);
        return;
      }
      if (!r.ok) {
        setNotice("锁座失败，请重试");
        return;
      }
      setSelected((prev) => new Set(prev).add(seat.id));
      setSeats((prev) => prev.map((s) => (s.id === seat.id ? { ...s, state: "locked" } : s)));
      setNotice(null);
    },
    [selected, showId],
  );

  const refreshSeats = useCallback(async () => {
    const r = await fetch(`/api/shows/${showId}/seats`);
    if (!r.ok) {
      setRefreshError(true);
      return;
    }
    const d = (await r.json()) as { seats: SeatData[] };
    setSeats(d.seats);
    setRefreshError(false);
  }, [showId]);

  const goCheckout = useCallback(() => {
    const labels = seats
      .filter((s) => selected.has(s.id))
      .map((s) => s.seat_label)
      .sort();
    if (labels.length === 0) return;
    router.push(`/checkout?show=${showId}&seats=${encodeURIComponent(labels.join(","))}`);
  }, [router, seats, selected, showId]);

  // —— Pointer 手势状态机 ——
  const clearLongPress = () => {
    if (gesture.current?.longPressTimer) {
      clearTimeout(gesture.current.longPressTimer);
      gesture.current.longPressTimer = null;
    }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setPop(null);

    if (pointers.current.size === 2) {
      // 进入捏合：取消可能的轻点/长按判定。
      clearLongPress();
      const [p1, p2] = [...pointers.current.values()];
      gesture.current = {
        mode: "pinch",
        startX: 0,
        startY: 0,
        seatId: null,
        pinchDist: Math.hypot(p2.x - p1.x, p2.y - p1.y),
        pinchScale: scaleRef.current,
        longPressTimer: null,
        longPressed: false,
      };
      return;
    }
    if (pointers.current.size > 1) return;

    const target = (e.target as HTMLElement).closest<HTMLElement>("[data-testid^='seat-']");
    const seatId = target ? Number(target.getAttribute("data-seat-id")) : null;
    gesture.current = {
      mode: "tap",
      startX: e.clientX,
      startY: e.clientY,
      seatId,
      pinchDist: 0,
      pinchScale: 1,
      longPressTimer: null,
      longPressed: false,
    };
    if (seatId !== null && target) {
      const rect = target.getBoundingClientRect();
      const g = gesture.current;
      g.longPressTimer = setTimeout(() => {
        if (!gesture.current || gesture.current !== g) return;
        g.mode = "longpress";
        g.longPressed = true;
        setPop({
          label: target.getAttribute("data-seat-label") ?? "",
          x: rect.left + rect.width / 2,
          y: rect.top,
        });
      }, LONG_PRESS_MS);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;

    if (g.mode === "pinch" && pointers.current.size >= 2) {
      const [p1, p2] = [...pointers.current.values()];
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      if (g.pinchDist > 0) setZoom((g.pinchScale * dist) / g.pinchDist);
      return;
    }
    if (g.mode === "tap") {
      const moved = Math.hypot(e.clientX - g.startX, e.clientY - g.startY);
      if (moved > MOVE_THRESHOLD_PX) {
        clearLongPress();
        g.mode = "swipe";
      }
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g) return;

    if (g.mode === "tap" && g.seatId !== null) {
      clearLongPress();
      const seat = seats.find((s) => s.id === g.seatId);
      if (seat) void toggleSeat(seat);
    }
    // longpress：松手只收起信息弹层，不选中（t3）。
    if (g.mode === "longpress" || g.longPressed) {
      setPop(null);
    }
    if (pointers.current.size === 0) {
      gesture.current = null;
    } else if (g.mode === "pinch" && pointers.current.size < 2) {
      // 捏合中抬起一指：剩余手指不再触发任何选座判定。
      gesture.current = { ...g, mode: "swipe", pinchDist: 0 };
    }
  };

  const onPointerCancel = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    clearLongPress();
    if (pointers.current.size === 0) gesture.current = null;
    setPop(null);
  };

  // —— 键盘（roving tabindex）——
  const onSeatKeyDown = (e: React.KeyboardEvent, seat: SeatData) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      setFocusLabel(seat.seat_label);
      void toggleSeat(seat);
      return;
    }
    let row = seat.row_label;
    let col = seat.col_num;
    if (e.key === "ArrowRight") col += 1;
    else if (e.key === "ArrowLeft") col -= 1;
    else if (e.key === "ArrowDown") row = ROW_ORDER[ROW_ORDER.indexOf(row) + 1] ?? row;
    else if (e.key === "ArrowUp") row = ROW_ORDER[ROW_ORDER.indexOf(row) - 1] ?? row;
    else return;
    e.preventDefault();
    const target = seatByLabel(row, col);
    if (!target) return; // 边界停住：焦点不丢出座位图。
    setFocusLabel(target.seat_label);
    document
      .querySelector<HTMLElement>(`[data-testid="seat-${target.seat_label}"]`)
      ?.focus();
  };

  const selectedCount = selected.size;
  const amount = (selectedCount * priceCents) / 100;

  return (
    <div className="seatmap-wrap">
      <div className="seatmap-toolbar">
        <button
          type="button"
          data-testid="seat-refresh"
          className="seatmap-refresh"
          onClick={() => void refreshSeats()}
        >
          刷新座位
        </button>
        <span className="seatmap-hint">单击选座 · 双指缩放 · 长按看座位信息</span>
      </div>

      {notice ? (
        <p className="seatmap-notice" role="status" data-testid="seat-notice">
          {notice}
        </p>
      ) : null}

      {refreshError ? (
        <div className="error-box" data-testid="seat-error">
          <p>座位数据加载失败，请稍后重试</p>
          <button type="button" data-testid="seat-retry" onClick={() => void refreshSeats()}>
            重试
          </button>
        </div>
      ) : null}

      <div
        className="seatmap-viewport"
        data-testid="seatmap-viewport"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        <div className="seatmap-zoom" data-testid="seatmap-zoom" style={{ transform: `scale(${scale})` }}>
          <div
            className="seatmap-fixedwrap"
            style={{
              width: 780,
              transform: `scale(${fit})`,
              transformOrigin: "top left",
            }}
          >
          <div
            className="seatmap-grid"
            data-testid="seatmap-grid"
            style={{ gridTemplateColumns: `repeat(${seatCols}, 56px)`, justifyContent: "center" }}
          >
            {seats.map((s) => (
              <button
                key={s.id}
                type="button"
                className="seat-btn"
                data-testid={`seat-${s.seat_label}`}
                data-seat-id={s.id}
                data-seat-label={s.seat_label}
                data-state={selected.has(s.id) ? "selected" : s.state}
                aria-pressed={selected.has(s.id)}
                aria-label={`座位 ${s.seat_label}`}
                tabIndex={s.seat_label === focusLabel ? 0 : -1}
                onKeyDown={(e) => onSeatKeyDown(e, s)}
              >
                {s.seat_label}
              </button>
            ))}
          </div>
          </div>
          <p className="screen-hint">银幕中央</p>
        </div>

        {pop ? (
          <div
            className="seat-info-pop"
            data-testid="seat-info-pop"
            style={{ left: pop.x, top: pop.y - 8, transform: "translate(-50%, -100%)" }}
          >
            <strong data-testid="seat-info-label">{pop.label}</strong>
            <span> · ¥{(priceCents / 100).toFixed(2)}</span>
          </div>
        ) : null}
      </div>

      <div className="selection-bar" data-testid="selection-bar">
        <span>
          已选 {selectedCount} 座 · 合计 ¥{amount.toFixed(2)}
        </span>
        <button
          type="button"
          className="checkout-button"
          data-testid="checkout-button"
          disabled={selectedCount === 0}
          onClick={goCheckout}
        >
          去结账
        </button>
      </div>
    </div>
  );
}