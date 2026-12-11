// Runs once when a server instance starts (Next.js instrumentation).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { syncAccessAtStartup } = await import("./server/access-startup");
  await syncAccessAtStartup();
}
