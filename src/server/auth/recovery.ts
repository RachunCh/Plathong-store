import "server-only";

import { cookies, headers } from "next/headers";

// Set when a reset link is confirmed, so the new-password page can only be
// reached through a reset link and not by any signed-in session.
const RECOVERY_COOKIE = "pt_recovery";
const RECOVERY_MAX_AGE_SECONDS = 15 * 60;

export async function markRecovery() {
  // Secure whenever the request came in over https (always on the live site).
  const secure = (await headers()).get("x-forwarded-proto") === "https";
  (await cookies()).set(RECOVERY_COOKIE, "1", {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: RECOVERY_MAX_AGE_SECONDS,
  });
}

export async function hasRecoveryCookie(): Promise<boolean> {
  return (await cookies()).has(RECOVERY_COOKIE);
}

export async function clearRecovery() {
  (await cookies()).delete(RECOVERY_COOKIE);
}
