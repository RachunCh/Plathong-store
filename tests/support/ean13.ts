// The 95 bars-and-gaps ("1" = bar) of an EAN-13 / JAN barcode, to draw a barcode for the scanner tests.
const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

export function ean13Modules(code: string): string {
  const digits = [...code].map(Number);
  if (digits.length !== 13 || digits.some(Number.isNaN)) throw new Error("EAN-13 needs 13 digits");
  const left = digits.slice(1, 7).map((digit, index) => (PARITY[digits[0]][index] === "L" ? L : G)[digit]);
  const right = digits.slice(7).map((digit) => R[digit]);
  return `101${left.join("")}01010${right.join("")}101`;
}

// The barcode as a grayscale picture (0 = black bar, 255 = white), with a quiet zone around it.
export function ean13Gray(code: string, moduleWidth = 4, height = 120) {
  const modules = ean13Modules(code);
  const quiet = 10;
  const width = (modules.length + quiet * 2) * moduleWidth;
  const gray = new Uint8ClampedArray(width * height).fill(255);
  for (let y = 10; y < height - 10; y++) {
    for (let index = 0; index < modules.length; index++) {
      if (modules[index] !== "1") continue;
      for (let x = 0; x < moduleWidth; x++) gray[y * width + (quiet + index) * moduleWidth + x] = 0;
    }
  }
  return { gray, width, height };
}
