import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFoundPage() {
  return (
    <>
      <h1 className="text-xl font-semibold">We can&apos;t find that page</h1>
      <p className="mt-2 max-w-prose">The address may be mistyped, or the page may have moved.</p>
      <Link href="/" className="mt-4 inline-flex min-h-10 items-center font-medium text-brand underline">
        Go to the start page
      </Link>
    </>
  );
}
