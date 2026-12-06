import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Where pages send a person whose session is still valid but who no longer has
// an active staff account (for example, just deactivated). A page can't clear
// cookies itself, and going straight to /login would bounce them back to the
// dashboard forever because the proxy still sees a session. Clearing it here ends
// the loop.
export async function GET(request: Request) {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });
  return NextResponse.redirect(new URL("/login", request.url));
}
