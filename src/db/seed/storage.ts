import { createClient } from "@supabase/supabase-js";

// Creates (or updates) the public bucket that holds product photos. Safe to run
// repeatedly. Needs SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local.
const BUCKET = "product-images";
const options = {
  public: true,
  fileSizeLimit: 2 * 1024 * 1024,
  allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
};

async function main() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY must be set (.env.local)");
  }

  const supabase = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: existing } = await supabase.storage.getBucket(BUCKET);
  if (existing) {
    const { error } = await supabase.storage.updateBucket(BUCKET, options);
    if (error) throw error;
    console.log(`Updated bucket "${BUCKET}".`);
  } else {
    const { error } = await supabase.storage.createBucket(BUCKET, options);
    if (error) throw error;
    console.log(`Created bucket "${BUCKET}".`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
