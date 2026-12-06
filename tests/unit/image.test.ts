import { describe, expect, it } from "vitest";
import { MAX_IMAGE_BYTES, checkImage } from "@/server/products/image";

const bytes = (...values: number[]) => new Uint8Array(values);
const padded = (header: number[], size = 64) => {
  const data = new Uint8Array(size);
  data.set(header);
  return data;
};

describe("checkImage", () => {
  it("recognises JPEG, PNG and WebP by their first bytes", () => {
    expect(checkImage(padded([0xff, 0xd8, 0xff, 0xe0]))).toEqual({ ok: true, contentType: "image/jpeg", ext: "jpg" });
    expect(checkImage(padded([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toEqual({ ok: true, contentType: "image/png", ext: "png" });
    const webp = padded([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    expect(checkImage(webp)).toEqual({ ok: true, contentType: "image/webp", ext: "webp" });
  });

  it("rejects other files even if renamed (GIF, PDF, text, HTML)", () => {
    for (const header of [
      [0x47, 0x49, 0x46, 0x38], // GIF
      [0x25, 0x50, 0x44, 0x46], // %PDF
      [0x3c, 0x68, 0x74, 0x6d, 0x6c], // <html
      [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x41, 0x56, 0x49, 0x20], // RIFF but AVI
    ]) {
      expect(checkImage(padded(header))).toEqual({ ok: false, error: "invalid_image" });
    }
  });

  it("rejects empty and oversized files", () => {
    expect(checkImage(bytes())).toEqual({ ok: false, error: "invalid_image" });
    const big = new Uint8Array(MAX_IMAGE_BYTES + 1);
    big.set([0xff, 0xd8, 0xff]);
    expect(checkImage(big)).toEqual({ ok: false, error: "image_too_large" });
    const max = new Uint8Array(MAX_IMAGE_BYTES);
    max.set([0xff, 0xd8, 0xff]);
    expect(checkImage(max).ok).toBe(true);
  });
});
