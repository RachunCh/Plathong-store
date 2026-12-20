// Reads barcodes and QR codes from camera frames. The browser's own BarcodeDetector is used when it can read
// every format we need (Chrome on Android and some desktops); Safari on iPhone and iPad has none, so the
// ZXing library (plain JavaScript, loaded only when the scanner opens) reads the frames there.

export type FrameDecoder = { detect(video: HTMLVideoElement): Promise<string | null> };

// JAN/EAN-13 and EAN-8, UPC-A and UPC-E, Code 128 and QR.
const NATIVE_FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "qr_code"] as const;

type ZXing = typeof import("@zxing/library");

// Reads one grayscale picture (one byte per pixel); null when there is no code in it.
export function createZxingDecoder(zx: ZXing) {
  const reader = new zx.MultiFormatReader();
  const hints = new Map<import("@zxing/library").DecodeHintType, unknown>([
    [zx.DecodeHintType.POSSIBLE_FORMATS, [zx.BarcodeFormat.EAN_13, zx.BarcodeFormat.EAN_8, zx.BarcodeFormat.UPC_A, zx.BarcodeFormat.UPC_E, zx.BarcodeFormat.CODE_128, zx.BarcodeFormat.QR_CODE]],
    [zx.DecodeHintType.TRY_HARDER, true],
  ]);
  return (gray: Uint8ClampedArray, width: number, height: number): string | null => {
    try {
      const bitmap = new zx.BinaryBitmap(new zx.HybridBinarizer(new zx.RGBLuminanceSource(gray, width, height)));
      return reader.decode(bitmap, hints).getText();
    } catch {
      // NotFoundException and friends: nothing readable in this frame.
      return null;
    }
  };
}

type NativeDetector = { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> };
type NativeDetectorClass = { new (options: { formats: string[] }): NativeDetector; getSupportedFormats(): Promise<string[]> };

async function nativeDecoder(): Promise<FrameDecoder | null> {
  const Detector = (globalThis as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
  if (!Detector) return null;
  try {
    const supported = await Detector.getSupportedFormats();
    if (!NATIVE_FORMATS.every((format) => supported.includes(format))) return null;
    const detector = new Detector({ formats: [...NATIVE_FORMATS] });
    return {
      async detect(video) {
        try {
          return (await detector.detect(video))[0]?.rawValue ?? null;
        } catch {
          return null;
        }
      },
    };
  } catch {
    return null;
  }
}

// Frames are shrunk to this width before reading: plenty for a barcode, and fast on an iPad.
const MAX_WIDTH = 960;

export async function createFrameDecoder(): Promise<FrameDecoder> {
  const native = await nativeDecoder();
  if (native) return native;

  const decode = createZxingDecoder(await import("@zxing/library"));
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  return {
    async detect(video) {
      if (!context || !video.videoWidth || !video.videoHeight) return null;
      const scale = Math.min(1, MAX_WIDTH / video.videoWidth);
      const width = Math.round(video.videoWidth * scale);
      const height = Math.round(video.videoHeight * scale);
      canvas.width = width;
      canvas.height = height;
      context.drawImage(video, 0, 0, width, height);
      const { data } = context.getImageData(0, 0, width, height);
      const gray = new Uint8ClampedArray(width * height);
      for (let pixel = 0, offset = 0; pixel < gray.length; pixel++, offset += 4) {
        gray[pixel] = (data[offset] * 77 + data[offset + 1] * 150 + data[offset + 2] * 29) >> 8;
      }
      return decode(gray, width, height);
    },
  };
}
