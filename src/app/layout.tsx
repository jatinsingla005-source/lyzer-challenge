import type { Metadata } from "next";
import type { ReactNode } from "react";
import { product } from "@/config/product";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: product.shortName, template: `%s | ${product.shortName}` },
  description: product.line,
  // An empty icon stops browsers asking for a favicon.ico that doesn't exist.
  icons: { icon: "data:," },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans text-base">
        <a
          href="#content"
          className="sr-only rounded-control bg-surface px-4 py-2 text-sm font-medium text-brand focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
        >
          Skip to content
        </a>
        <header className="border-b border-line bg-surface px-6 py-3">
          <p className="font-semibold text-brand">{product.shortName}</p>
        </header>
        <main id="content" tabIndex={-1} className="mx-auto max-w-7xl p-6">
          {children}
        </main>
      </body>
    </html>
  );
}
