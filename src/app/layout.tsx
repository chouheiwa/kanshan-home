import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kanshan Home · 看山家裝",
  description: "AI interior-design agent for overseas homeowners, furnished from China's Greater Bay Area factories.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
