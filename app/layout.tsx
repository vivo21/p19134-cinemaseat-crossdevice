import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import SiteHeader from "./SiteHeader";
import "./globals.css";

export const metadata: Metadata = {
  title: "cinemaseat 选座购票",
  description: "影院选座购票（跨端适配题包）",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

// 顶栏六分支共用：SiteHeader 是客户端组件（b4 窄屏折叠）；
// 导航用 next/link 客户端路由（h3 断言整页不重载）。
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <SiteHeader />
        <main className="page-main">{children}</main>
      </body>
    </html>
  );
}