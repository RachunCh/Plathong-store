import { describe, expect, it } from "vitest";
import { bundleSplit } from "@/server/sales/bundles";

// ¥200 a piece, or 5 for ¥800.
const pack = { contents: 5, price: 800 };

describe("bundleSplit (automatic pack pricing)", () => {
  it("every whole pack's worth of pieces becomes a pack, the rest stays loose", () => {
    expect(bundleSplit(5, 200, pack)).toEqual({ packs: 1, rest: 0 });
    expect(bundleSplit(6, 200, pack)).toEqual({ packs: 1, rest: 1 });
    expect(bundleSplit(14, 200, pack)).toEqual({ packs: 2, rest: 4 });
    expect(bundleSplit(10, 200, pack)).toEqual({ packs: 2, rest: 0 });
  });

  it("nothing changes below one pack, or without a pack", () => {
    expect(bundleSplit(4, 200, pack)).toBeNull();
    expect(bundleSplit(1, 200, pack)).toBeNull();
    expect(bundleSplit(9, 200, null)).toBeNull();
  });

  it("a pack that is not cheaper than the pieces is never used (the customer is never charged more)", () => {
    expect(bundleSplit(5, 200, { contents: 5, price: 1000 })).toBeNull(); // the same
    expect(bundleSplit(5, 200, { contents: 5, price: 1200 })).toBeNull(); // dearer
    expect(bundleSplit(5, 150, pack)).toBeNull(); // a special piece price makes the pieces cheaper (750 < 800)
    expect(bundleSplit(5, 170, pack)).toEqual({ packs: 1, rest: 0 }); // 850 > 800
  });

  it("only whole pieces and whole-piece packs", () => {
    expect(bundleSplit(5.5, 200, pack)).toBeNull();
    expect(bundleSplit(5, 200, { contents: 0.25, price: 10 })).toBeNull();
    expect(bundleSplit(5, 200, { contents: 1, price: 10 })).toBeNull();
  });
});
