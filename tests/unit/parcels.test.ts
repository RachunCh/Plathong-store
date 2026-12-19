import { describe, expect, it } from "vitest";
import { type Parcel, groupParcels, parcelsTotal } from "@/server/sales/delivery";

const p = (kind: Parcel["kind"], deliveryFee: number, extraFee: number | null = null): Parcel => ({ kind, deliveryFee, extraFee });

describe("grouping the parcels for the delivery note", () => {
  it("lists freeze, then cool, then normal, and leaves out a type with no parcel", () => {
    const groups = groupParcels([p("normal", 300), p("cool", 200, 100), p("freeze", 600, 300)]);
    expect(groups.map((group) => [group.kind, group.count])).toEqual([["freeze", 1], ["cool", 1], ["normal", 1]]);
    expect(groupParcels([p("normal", 300)]).map((group) => group.kind)).toEqual(["normal"]);
    expect(groupParcels([])).toEqual([]);
  });

  it("merges parcels of the same type with the same fees into one row with a count, keeping the order they first appear in", () => {
    const groups = groupParcels([p("normal", 300), p("normal", 600), p("normal", 600), p("normal", 300), p("normal", 600)]);
    expect(groups).toEqual([{ kind: "normal", count: 5, rows: [{ deliveryFee: 300, extraFee: null, count: 2 }, { deliveryFee: 600, extraFee: null, count: 3 }] }]);
  });

  it("a cool or freeze parcel is only merged when its additional fee is the same too", () => {
    const groups = groupParcels([p("freeze", 200, 600), p("freeze", 100, 300), p("freeze", 200, 600), p("freeze", 200, 300)]);
    expect(groups[0].rows).toEqual([
      { deliveryFee: 200, extraFee: 600, count: 2 },
      { deliveryFee: 100, extraFee: 300, count: 1 },
      { deliveryFee: 200, extraFee: 300, count: 1 },
    ]);
  });

  it("adds up both fees of every parcel", () => {
    expect(parcelsTotal([p("freeze", 200, 600), p("normal", 300), p("cool", 100, 300)])).toBe(1500);
    expect(parcelsTotal([])).toBe(0);
  });
});
