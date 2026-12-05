import "server-only";

import { headers } from "next/headers";

// The address the visitor used (for links in emails). On the live site this is
// the https domain; Supabase also checks redirect addresses against its allow list.
export async function siteUrl(): Promise<string> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const proto = requestHeaders.get("x-forwarded-proto") ?? "https";
  return `${proto}://${host}`;
}
