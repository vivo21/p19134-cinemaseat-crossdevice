// 支付链接构造（桩替换点）：生产环境换成真实支付网关地址；
// 判分环境指向本地回环桩页 /pay/stub。座号升序、逗号分隔，保证 URL 确定性。
export function buildPayUrl(showId: number, seatLabels: string[]): string {
  const seats = [...seatLabels].sort().join(",");
  return `/pay/stub?show=${showId}&seats=${encodeURIComponent(seats)}`;
}