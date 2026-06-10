import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "StockScreening — Investment Research Terminal",
  description:
    "Full-stack equity research app: live market data, deterministic scoring, due-diligence workbench, and exportable strategy tickets. Built with Next.js and TypeScript.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
