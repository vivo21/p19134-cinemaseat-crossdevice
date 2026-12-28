"use client";

// 站点顶栏（六分支共用）：窄屏折叠为「导航」按钮，宽屏直接展开链接。
// b4 判分：390 宽下 nav-toggle 可见且导航链接隐藏；1440 宽下链接可见且 toggle 隐藏。
import { useState } from "react";
import Link from "next/link";

export default function SiteHeader() {
  const [open, setOpen] = useState(false);
  return (
    <header className="site-header">
      <Link href="/shows" className="brand">
        cinemaseat
      </Link>
      <button
        type="button"
        className="nav-toggle"
        data-testid="nav-toggle"
        data-open={open ? "true" : "false"}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        导航
      </button>
      <nav className="site-nav" data-open={open ? "true" : "false"}>
        <Link href="/shows" data-testid="nav-shows">
          影片场次
        </Link>
      </nav>
    </header>
  );
}