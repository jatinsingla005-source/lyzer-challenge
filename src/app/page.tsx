import { product } from "@/config/product";

export default function HomePage() {
  return (
    <>
      <h1 className="text-xl font-semibold">{product.name}</h1>
      <p className="mt-2 text-lg text-ink-muted">{product.line}</p>
      <p className="mt-6 max-w-prose">Sign-in and the submission queue aren&apos;t open yet.</p>
    </>
  );
}
