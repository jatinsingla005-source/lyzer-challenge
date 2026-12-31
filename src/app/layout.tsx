import type { Metadata } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { product } from "@/config/product";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: product.shortName, template: `%s · ${product.shortName}` },
  description: product.line,
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Each response has its own script nonce (src/proxy.ts), so no page can be built in advance.
  await connection();
  return (
    <html lang="en-US">
      <body>{children}</body>
    </html>
  );
}
