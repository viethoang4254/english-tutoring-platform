import type { ReactNode } from "react";
import type { Metadata } from "next";
import { brandLogos } from "../components/brand-logo";
import { Providers } from "./providers";
import "./globals.css";

export const metadata: Metadata = {
  icons: { icon: { url: brandLogos.icon, type: "image/svg+xml" } },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
