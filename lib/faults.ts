// 判分接缝：故障注入开关（进程内内存，不落盘、不跨进程）。
// POST /api/faults/seats { show_id, fail } 写入；座位数据源读取。
// （路径不用 __ 前缀：Next.js 会把下划线开头的目录当私有文件夹排除出路由表。）
// 判分用它确定性地制造「座位源不可用」，验证重试界面；生产实现可换成熔断器指标。
const seatFaults = new Map<number, boolean>();

export function setSeatFault(showId: number, fail: boolean): void {
  if (fail) seatFaults.set(showId, true);
  else seatFaults.delete(showId);
}

export function isSeatFault(showId: number): boolean {
  return seatFaults.get(showId) === true;
}

export function clearSeatFaults(): void {
  seatFaults.clear();
}