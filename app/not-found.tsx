import Link from "next/link";

// 404 页（六分支共用）：r2 与 h 组断言 data-testid="not-found" 存在。
export default function NotFound() {
  return (
    <div className="not-found-box" data-testid="not-found">
      <p>场次不存在或已下架</p>
      <p>
        <Link href="/shows">返回影片场次</Link>
      </p>
    </div>
  );
}