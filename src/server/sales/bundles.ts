// Automatic pack pricing: when a customer buys loose pieces of a product that has a pack, every whole
// pack's worth of pieces is charged at the pack price and only the pieces left over at the piece price
// (6 pieces of a product sold ¥200 a piece or 5 for ¥800 cost ¥800 + ¥200). Pure functions, so the quote
// shown at the register and the checkout can never disagree.

export type PackOffer = {
  contents: number;
  // The pack's price for this customer (its special group price, else its standard price).
  price: number;
};

export type Bundle = { packs: number; rest: number };

// How the pieces split into whole packs and a rest, or null when nothing is bundled: not whole pieces,
// fewer than one pack's worth, or the pack is no cheaper than the same pieces (a customer is never charged
// more for being given a pack price).
export function bundleSplit(quantity: number, unitPrice: number, pack: PackOffer | null): Bundle | null {
  if (!pack || !Number.isInteger(quantity) || !Number.isInteger(pack.contents) || pack.contents < 2) return null;
  const packs = Math.floor(quantity / pack.contents);
  if (packs < 1) return null;
  if (pack.price >= pack.contents * unitPrice) return null;
  return { packs, rest: quantity - packs * pack.contents };
}
