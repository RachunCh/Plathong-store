import { describe, expect, it } from "vitest";
import { normalizeTNumber, storeSettingsSchema } from "@/server/settings/schema";

const valid = {
  companyNameJa: "株式会社 プラトーン・アジアンフード",
  companyNameEn: "Plathong Asian Food Co.,Ltd.",
  postalCode: "290-0051",
  addressJa: "千葉県市原市君塚2-13-11",
  addressEn: "Chiba-ken, Ichihara-shi",
  phone: "0436-23-1542",
  email: "plathongstore@gmail.com",
  tNumber: "T9040001055774",
};

describe("normalizeTNumber", () => {
  it("accepts T + 13 digits however it is typed", () => {
    expect(normalizeTNumber("T9040001055774")).toBe("T9040001055774");
    expect(normalizeTNumber(" t9040001055774 ")).toBe("T9040001055774");
    expect(normalizeTNumber("T9-0400-0105-5774")).toBe("T9040001055774");
    expect(normalizeTNumber("Ｔ９０４０００１０５５７７４")).toBe("T9040001055774");
  });

  it("refuses anything else", () => {
    expect(normalizeTNumber("9040001055774")).toBeNull();
    expect(normalizeTNumber("T904000105577")).toBeNull();
    expect(normalizeTNumber("T90400010557745")).toBeNull();
    expect(normalizeTNumber("TABCDEFGHIJKLM")).toBeNull();
  });
});

describe("storeSettingsSchema", () => {
  it("accepts the owner's details and cleans them", () => {
    const parsed = storeSettingsSchema.parse({ ...valid, postalCode: "2900051", phone: "0436 23 1542", tNumber: "t9040001055774" });
    expect(parsed).toMatchObject({ postalCode: "290-0051", phone: "0436231542", tNumber: "T9040001055774" });
  });

  it("lets the T-number and email be empty", () => {
    const parsed = storeSettingsSchema.parse({ ...valid, tNumber: "  ", email: "" });
    expect(parsed.tNumber).toBeNull();
    expect(parsed.email).toBeNull();
  });

  it.each([
    ["tNumber", "T123"],
    ["postalCode", "12-34"],
    ["phone", "abc"],
    ["email", "not-an-email"],
    ["companyNameJa", "   "],
    ["addressJa", ""],
  ])("refuses a bad %s", (field, value) => {
    expect(storeSettingsSchema.safeParse({ ...valid, [field]: value }).success).toBe(false);
  });
});
