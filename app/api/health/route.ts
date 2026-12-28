import { NextResponse } from "next/server";

// 健康检查（六分支共用）：global-setup 用它等待服务就绪。
export async function GET() {
  return NextResponse.json({ ok: true });
}