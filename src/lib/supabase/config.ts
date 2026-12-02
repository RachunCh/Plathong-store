// Server-side only: these variables intentionally have no NEXT_PUBLIC_ prefix,
// so Supabase is never configured in the browser bundle.
export function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL;
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) return null;
  return { url, publishableKey };
}
