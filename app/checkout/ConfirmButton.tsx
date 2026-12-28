"use client";

// 确认下单按钮（参考解）：POST /api/shows/{id}/checkout（校验锁归属），
// 成功后跳 /checkout-done 并带上订单参数。锁归属不齐时接口回 409，这里提示并停留。
import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  showId: number;
  seatIds: number[];
  seatLabels: string[];
}

export default function ConfirmButton({ showId, seatIds, seatLabels }: Props) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    const r = await fetch(`/api/shows/${showId}/checkout`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ seat_ids: seatIds }),
    });
    setBusy(false);
    if (!r.ok) {
      const d = (await r.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(d?.error?.message ?? "下单失败，请重新选座");
      return;
    }
    const seatsParam = encodeURIComponent([...seatLabels].sort().join(","));
    router.push(`/checkout-done?show=${showId}&seats=${seatsParam}`);
  };

  return (
    <div>
      <button
        type="button"
        className="checkout-button"
        data-testid="checkout-confirm"
        disabled={busy}
        onClick={() => void confirm()}
      >
        {busy ? "下单中…" : "确认下单"}
      </button>
      {error ? (
        <p role="alert" style={{ color: "var(--accent)", marginTop: 8 }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}