// Decides whether a code the camera reads is a new scan. A camera sees the same barcode in many frames a second,
// so the same code is ignored for `windowMs` after it was last seen. The time is refreshed on every sighting:
// holding the camera on one item adds it once, and the next one needs the code to leave the picture for a moment.
export function createScanGate(windowMs = 1200) {
  let last: { code: string; at: number } | null = null;
  return {
    accept(code: string, now: number = Date.now()): boolean {
      const repeat = last !== null && last.code === code && now - last.at < windowMs;
      last = { code, at: now };
      return !repeat;
    },
    reset() {
      last = null;
    },
  };
}
