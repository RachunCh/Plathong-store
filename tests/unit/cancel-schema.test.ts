import { describe, expect, it } from "vitest";
import { cancelSchema } from "@/server/sales/cancel-schema";

describe("cancelSchema", () => {
  it("needs a reason, trimmed", () => {
    expect(cancelSchema.parse({ reason: "  Customer changed their mind  " })).toEqual({ reason: "Customer changed their mind" });
  });

  it("refuses an empty or blank reason, and one that is too long", () => {
    expect(cancelSchema.safeParse({ reason: "" }).success).toBe(false);
    expect(cancelSchema.safeParse({ reason: "   " }).success).toBe(false);
    expect(cancelSchema.safeParse({ reason: "x".repeat(501) }).success).toBe(false);
    expect(cancelSchema.safeParse({ reason: "x".repeat(500) }).success).toBe(true);
    expect(cancelSchema.safeParse({}).success).toBe(false);
  });
});
