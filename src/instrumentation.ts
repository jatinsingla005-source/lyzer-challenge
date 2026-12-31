export async function register(): Promise<void> {
  // Imported here because process.exit doesn't exist in the Edge runtime.
  if (process.env.NEXT_RUNTIME === "nodejs") await import("./instrumentation-node");
}
