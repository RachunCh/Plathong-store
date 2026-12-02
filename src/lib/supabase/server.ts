import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabaseConfig } from "./config";

// Create a new client per request; it reads and writes the session cookies.
export async function createSupabaseServerClient() {
  // Read request data first so callers are always treated as request-time.
  const cookieStore = await cookies();

  const config = getSupabaseConfig();
  if (!config) {
    throw new Error("SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are not set");
  }

  return createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Called from a Server Component, which cannot set cookies. The
          // proxy refreshes the session, so this is safe to ignore.
        }
      },
    },
  });
}
