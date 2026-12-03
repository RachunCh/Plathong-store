// Pure helpers (no server-only imports) so they can be tested on their own.

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

export type ImageCheck =
  | { ok: true; contentType: "image/jpeg" | "image/png" | "image/webp"; ext: "jpg" | "png" | "webp" }
  | { ok: false; error: "invalid_image" | "image_too_large" };

// Decides the file type from its first bytes, not from its name or the
// browser-supplied type, so a renamed file can't be uploaded as a photo.
export function checkImage(bytes: Uint8Array): ImageCheck {
  if (bytes.length === 0) return { ok: false, error: "invalid_image" };
  if (bytes.length > MAX_IMAGE_BYTES) {
    return { ok: false, error: "image_too_large" };
  }

  const startsWith = (signature: number[], offset = 0) =>
    signature.every((byte, index) => bytes[offset + index] === byte);

  if (startsWith([0xff, 0xd8, 0xff])) {
    return { ok: true, contentType: "image/jpeg", ext: "jpg" };
  }
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { ok: true, contentType: "image/png", ext: "png" };
  }
  // WebP: "RIFF" .... "WEBP"
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) {
    return { ok: true, contentType: "image/webp", ext: "webp" };
  }
  return { ok: false, error: "invalid_image" };
}
