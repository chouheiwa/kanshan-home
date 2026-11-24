import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kanshan Home · 看山家装 — 云端 3D 全屋家装工作台",
  description: "Cloud 3D whole-home interior design workbench with AI layout, tiling, custom cabinets, lighting simulation, 6-sheet CAD drawings and Greater Bay Area factory direct sourcing.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
