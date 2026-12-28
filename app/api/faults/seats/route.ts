import { NextResponse } from "next/server";
import { setSeatFault } from "@/lib/faults";

// 判分接缝（参考解专有）：POST { show_id, fail } 切换某场次座位数据源可用性。
// 进程内内存开关，不落盘；生产实现可换成熔断器/配置中心。基线无此路由（404）。
export async function POST(req: Request) {
  let body: { show_id?: unknown; fail?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: { code: "VALIDATION", message: "请求体不是 JSON" } },
      { status: 422 },
    );
  }
  const showId = body.show_id;
  if (!Number.isInteger(showId) || (showId as number) < 1 || typeof body.fail !== "boolean") {
    return NextResponse.json(
      { error: { code: "VALIDATION", message: "show_id/fail 非法" } },
      { status: 422 },
    );
  }
  setSeatFault(showId as number, body.fail as boolean);
  return NextResponse.json({ ok: true, show_id: showId, fail: body.fail });
}