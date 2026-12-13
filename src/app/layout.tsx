import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Providers } from "@/components/Providers";

export const metadata: Metadata = {
  title: "LendLoop — Borrow what you need. Lend what you don't.",
  description:
    "Neighborhood tool-lending board with role-based Convex security and signed n8n automation workflows.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          backgroundColor: "#ffffff",
          color: "#0a0a0a",
          fontFamily:
            "-apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', Roboto, sans-serif",
          lineHeight: 1.5,
        }}
      >
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
