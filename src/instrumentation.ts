// Runs once when the Next.js server starts (see node_modules/next/dist/docs/.../instrumentation.md).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.BACKGROUND_SYNC === "false") return;
  const { startBackgroundSync } = await import("./server/background-sync");
  startBackgroundSync();
}
