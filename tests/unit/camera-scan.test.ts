import { describe, expect, it } from "vitest";
import { createZxingDecoder } from "@/lib/barcode-decode";
import { cameraProblem, cameraSupport } from "@/lib/camera";
import { createScanGate } from "@/lib/scan-gate";
import { ean13Gray, ean13Modules } from "../support/ean13";

describe("the duplicate-scan gate", () => {
  it("accepts a code once, and ignores it while the camera keeps seeing it", () => {
    const gate = createScanGate(1200);
    expect(gate.accept("4901", 0)).toBe(true);
    expect(gate.accept("4901", 100)).toBe(false);
    expect(gate.accept("4901", 1100)).toBe(false);
    // Still in view: the time counts from the last sighting, so holding the camera there adds nothing more.
    expect(gate.accept("4901", 2200)).toBe(false);
    expect(gate.accept("4901", 3500)).toBe(true);
  });

  it("accepts a different code at once, and the first code again once it was away for the window", () => {
    const gate = createScanGate(1200);
    expect(gate.accept("A", 0)).toBe(true);
    expect(gate.accept("B", 50)).toBe(true);
    expect(gate.accept("A", 100)).toBe(true);
    expect(gate.accept("A", 100 + 1200)).toBe(true);
  });

  it("forgets the last code on reset", () => {
    const gate = createScanGate();
    gate.accept("A", 0);
    gate.reset();
    expect(gate.accept("A", 10)).toBe(true);
  });
});

describe("camera support and problems", () => {
  it("needs HTTPS and the camera API", () => {
    expect(cameraSupport({ isSecureContext: false, getUserMedia: () => {} })).toBe("insecure");
    expect(cameraSupport({ isSecureContext: true })).toBe("unsupported");
    expect(cameraSupport({ isSecureContext: true, getUserMedia: () => {} })).toBe("ok");
  });

  it("names the reason the browser gave", () => {
    expect(cameraProblem({ name: "NotAllowedError" })).toBe("denied");
    expect(cameraProblem({ name: "NotFoundError" })).toBe("nocamera");
    expect(cameraProblem({ name: "NotReadableError" })).toBe("busy");
    expect(cameraProblem(new Error("boom"))).toBe("error");
    expect(cameraProblem(null)).toBe("error");
  });
});

describe("reading a barcode picture", () => {
  it("draws a valid EAN-13", () => {
    expect(ean13Modules("4901234567894")).toHaveLength(95);
    expect(() => ean13Modules("123")).toThrow();
  });

  it("reads a JAN/EAN-13 barcode, and returns null for a picture without one", async () => {
    const decode = createZxingDecoder(await import("@zxing/library"));
    const { gray, width, height } = ean13Gray("4901234567894");
    expect(decode(gray, width, height)).toBe("4901234567894");
    expect(decode(new Uint8ClampedArray(width * height).fill(255), width, height)).toBeNull();
  });
});
