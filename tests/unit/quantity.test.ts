import { describe, expect, it } from "vitest";
import { isWeightSum, parseQuantity, parseWeight } from "@/lib/quantity";

describe("parseQuantity", () => {
  it("reads whole numbers and up to 3 decimals, above zero; full-width digits too", () => {
    expect(parseQuantity("12")).toBe(12);
    expect(parseQuantity("0.786")).toBe(0.786);
    expect(parseQuantity(" １２ ")).toBe(12);
  });

  it.each(["", "0", "0.000", "-1", "1.2345", "12345", "abc", "1,5", "1e3", "0.435+0.5"])("refuses %j", (value) => {
    expect(parseQuantity(value)).toBeNull();
  });
});

describe("parseWeight", () => {
  it("reads one weight like a quantity", () => {
    expect(parseWeight("0.435")).toBe(0.435);
    expect(parseWeight("2")).toBe(2);
  });

  it("adds several bags typed with +, without rounding errors", () => {
    expect(parseWeight("0.435+0.52")).toBe(0.955);
    expect(parseWeight(" 0.1 + 0.2 ")).toBe(0.3); // 0.1 + 0.2 is 0.30000000000000004 in plain arithmetic
    expect(parseWeight("0.435＋0.520＋１")).toBe(1.955); // full-width + and digits
    expect(parseWeight("0.001+0.001+0.001")).toBe(0.003);
  });

  it.each(["", "+", "0.5+", "+0.5", "0.5++0.5", "0.5+abc", "0.5+0", "0.5-0.2", "0.5*2", "0.4355+1", "1,5+1"])("refuses %j", (value) => {
    expect(parseWeight(value)).toBeNull();
  });

  it("keeps the total within 9,999 kg", () => {
    expect(parseWeight("9999")).toBe(9999);
    expect(parseWeight("9999+0.001")).toBeNull();
    expect(parseWeight("5000+4999.999")).toBe(9999.999 > 9999 ? null : 9999);
  });

  it("tells a sum from a single weight", () => {
    expect(isWeightSum("0.435+0.52")).toBe(true);
    expect(isWeightSum("0.435＋0.52")).toBe(true);
    expect(isWeightSum("0.435")).toBe(false);
  });
});
