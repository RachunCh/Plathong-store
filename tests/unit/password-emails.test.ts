import { describe, expect, it } from "vitest";
import { passwordLinkEmail, passwordLinkUrl } from "@/server/auth/password-emails";

const LINK = "https://shop.example/reset-password/confirm?token_hash=abc&type=recovery";

describe("passwordLinkUrl", () => {
  it("builds the confirm page link and encodes the token", () => {
    expect(passwordLinkUrl("https://shop.example", "a+b/c=")).toBe(
      "https://shop.example/reset-password/confirm?token_hash=a%2Bb%2Fc%3D&type=recovery",
    );
  });
});

describe("passwordLinkEmail", () => {
  for (const kind of ["welcome", "reset"] as const) {
    for (const lang of ["th", "ja"] as const) {
      describe(`${kind} / ${lang}`, () => {
        const mail = passwordLinkEmail({ kind, lang, name: "Somchai", link: LINK });

        it("contains the link twice (own language and English) and the name", () => {
          expect(mail.text.split(LINK).length - 1).toBe(2);
          expect(mail.text).toContain("Somchai");
        });
        it("starts in the user's language and has English second", () => {
          const [first, second] = mail.text.split("----------");
          expect(first).toMatch(lang === "th" ? /[\u0E00-\u0E7F]/ : /[\u3040-\u30FF]/);
          expect(second).toContain("Hello Somchai");
        });
        it("never contains a password", () => {
          expect(mail.text.toLowerCase()).not.toMatch(/initial password|รหัสผ่านเริ่มต้น|初期パスワード/);
        });
        it("has a subject with the shop name and an English part", () => {
          expect(mail.subject).toContain("Plathong Asian Food");
          expect(mail.subject).toMatch(kind === "welcome" ? /Set your password/ : /Reset your password/);
        });
      });
    }
  }

  it("the reset email tells people who didn't ask to ignore it", () => {
    const mail = passwordLinkEmail({ kind: "reset", lang: "th", name: "N", link: LINK });
    expect(mail.text).toContain("ignore this email");
    expect(passwordLinkEmail({ kind: "welcome", lang: "th", name: "N", link: LINK }).text).not.toContain("ignore this email");
  });
});
