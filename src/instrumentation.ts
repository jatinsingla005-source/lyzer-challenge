export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { requireWebSettings } = await import("./server/start-web");
    requireWebSettings();
  }
}
