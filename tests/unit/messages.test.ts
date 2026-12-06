import { describe, expect, it } from "vitest";
import { MESSAGES, fieldErrorsFromIssues, text, type MessageCode } from "@/server/messages";

describe("MESSAGES", () => {
  it("has Thai, Japanese and English text for every code", () => {
    for (const [code, message] of Object.entries(MESSAGES)) {
      for (const lang of ["th", "ja", "en"] as const) {
        expect(message[lang]?.trim(), `${code}.${lang}`).toBeTruthy();
      }
    }
  });

  it("uses the thai/japanese script in th/ja and Latin text in en", () => {
    for (const [code, message] of Object.entries(MESSAGES)) {
      expect(message.th, `${code}.th`).toMatch(/[\u0E00-\u0E7F]/);
      expect(message.ja, `${code}.ja`).toMatch(/[\u3040-\u30FF\u4E00-\u9FFF]/);
      expect(message.en, `${code}.en`).toMatch(/[A-Za-z]/);
    }
  });
});

describe("text", () => {
  it("puts the user's language first and English second", () => {
    expect(text("th", "required")).toBe(`${MESSAGES.required.th} (${MESSAGES.required.en})`);
    expect(text("ja", "required")).toBe(`${MESSAGES.required.ja} (${MESSAGES.required.en})`);
  });
});

describe("fieldErrorsFromIssues", () => {
  it("maps issue codes to bilingual text, first issue per field wins", () => {
    const errors = fieldErrorsFromIssues(
      [
        { path: ["name"], message: "required" },
        { path: ["name"], message: "too_long" },
        { path: ["price"], message: "invalid_price" },
      ],
      "th",
    );
    expect(errors.name).toBe(text("th", "required"));
    expect(errors.price).toBe(text("th", "invalid_price"));
  });

  it("falls back to invalid_input for unknown codes and uses 'form' without a path", () => {
    const errors = fieldErrorsFromIssues(
      [{ path: [], message: "something odd" }, { path: ["x"], message: "not_a_code" }],
      "ja",
    );
    expect(errors.form).toBe(text("ja", "invalid_input" satisfies MessageCode));
    expect(errors.x).toBe(text("ja", "invalid_input"));
  });
});
