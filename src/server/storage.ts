import "server-only";

import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import type { ImageCheck } from "./products/image";

export const PRODUCT_IMAGE_BUCKET = "product-images";

// Uses the Supabase secret key, so this module must stay server-only and is
// the only place that touches storage.
function admin() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY are required for photo upload");
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

// Photos are not sensitive, so the bucket is public and files get random names.
export function productImageUrl(path: string | null): string | null {
  const base = process.env.SUPABASE_URL;
  if (!path || !base) return null;
  return `${base.replace(/\/$/, "")}/storage/v1/object/public/${PRODUCT_IMAGE_BUCKET}/${path}`;
}

export async function uploadProductImage(
  bytes: Uint8Array,
  check: Extract<ImageCheck, { ok: true }>,
): Promise<string> {
  const path = `products/${randomUUID()}.${check.ext}`;
  const { error } = await admin()
    .storage.from(PRODUCT_IMAGE_BUCKET)
    .upload(path, bytes, { contentType: check.contentType, upsert: false });
  if (error) throw new Error(`Photo upload failed: ${error.message}`);
  return path;
}

// Best effort: a leftover file is harmless, so failures are only logged.
export async function deleteProductImage(path: string | null | undefined) {
  if (!path) return;
  try {
    const { error } = await admin()
      .storage.from(PRODUCT_IMAGE_BUCKET)
      .remove([path]);
    if (error) console.error("Failed to delete photo", path, error.message);
  } catch (error) {
    console.error("Failed to delete photo", path, error);
  }
}
