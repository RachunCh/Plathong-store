import { afterAll } from "vitest";

// The in-memory database takes one connection, so each test file must release it
// before the next file starts.
afterAll(async () => {
  const globals = globalThis as unknown as {
    pgClient?: { end: (options?: { timeout?: number }) => Promise<void> };
  };
  await globals.pgClient?.end({ timeout: 1 });
});
