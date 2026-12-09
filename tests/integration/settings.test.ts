import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDatabase, rows, run } from "../support/db-helpers";
import { addUser } from "../support/fixtures";

const session = vi.hoisted(() => ({
  user: null as null | {
    id: string; displayName: string; preferredLanguage: "th" | "ja";
    role: { code: string; nameTh: string; nameJa: string }; permissions: Set<string>;
  },
}));

vi.mock("@/server/auth/session", () => ({
  requireUser: vi.fn(async () => {
    if (!session.user) throw new Error("redirect to login");
    return session.user;
  }),
  hasPermission: (user: { permissions: Set<string> }, code: string) => user.permissions.has(code),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { to });
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "test", "x-forwarded-for": "203.0.113.9" }) }));

import { saveSettings } from "@/server/settings/actions";
import { getStoreDetails } from "@/server/settings/service";

async function signIn(permissions: string[]) {
  const { id } = await addUser({ role: "owner" });
  session.user = {
    id, displayName: "Owner", preferredLanguage: "th",
    role: { code: "owner", nameTh: "เจ้าของ", nameJa: "オーナー" }, permissions: new Set(permissions),
  };
  return id;
}

const form = (patch: Record<string, string> = {}) => {
  const data = new FormData();
  const values = {
    companyNameJa: "株式会社 テスト", companyNameEn: "Test Co.,Ltd.", postalCode: "2900051",
    addressJa: "千葉県市原市", addressEn: "Ichihara, Chiba", phone: "0436-23-1542", email: "", tNumber: "T9040001055774",
    ...patch,
  };
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};

const attempt = async (data: FormData) => {
  try {
    return await saveSettings({ status: "idle", message: "", fieldErrors: {}, values: {} } as never, data);
  } catch (error) {
    return { redirected: (error as { to?: string }).to };
  }
};

beforeEach(async () => {
  await resetDatabase();
  await run(
    `update store_settings set company_name_ja = '旧会社', company_name_en = 'Old Co.', address_ja = '旧住所', t_number = 'T9040001055774'`,
  );
  session.user = null;
});

describe("saveSettings", () => {
  it("changes the store details, goes back to the screen and writes the audit log with before and after", async () => {
    const owner = await signIn(["settings.manage"]);
    expect(await attempt(form({ tNumber: "T1234567890123" }))).toEqual({ redirected: "/settings?saved=updated" });

    expect(await getStoreDetails()).toMatchObject({
      companyNameJa: "株式会社 テスト", postalCode: "290-0051", phone: "0436231542", email: null, tNumber: "T1234567890123",
    });
    const [log] = await rows<{ actor_id: string; before_data: { companyNameJa: string }; after_data: { tNumber: string } }>(
      "select actor_id, before_data, after_data from audit_logs where action = 'settings.update'",
    );
    expect(log.actor_id).toBe(owner);
    expect(log.before_data.companyNameJa).toBe("旧会社");
    expect(log.after_data.tNumber).toBe("T1234567890123");
  });

  it("can clear the T-number, so receipts leave the line out", async () => {
    await signIn(["settings.manage"]);
    await attempt(form({ tNumber: "" }));
    expect((await getStoreDetails())?.tNumber).toBeNull();
  });

  it("refuses a bad T-number and keeps what was typed, changing nothing", async () => {
    await signIn(["settings.manage"]);
    const result = (await attempt(form({ tNumber: "T123" }))) as { fieldErrors: Record<string, string>; values: Record<string, string> };
    expect(result.fieldErrors.tNumber).toBeTruthy();
    expect(result.values.tNumber).toBe("T123");
    expect((await getStoreDetails())?.companyNameJa).toBe("旧会社");
  });

  it("is refused for anyone without settings.manage", async () => {
    await signIn(["sale.create", "tax.manage"]);
    const result = (await attempt(form())) as { message?: string; redirected?: string };
    expect(result.redirected).toBeUndefined();
    expect((await getStoreDetails())?.companyNameJa).toBe("旧会社");
    expect(await rows("select 1 from audit_logs where action = 'settings.update'")).toHaveLength(0);
  });

  it("the database refuses a second settings row or a malformed T-number", async () => {
    await expect(run("insert into store_settings (id, company_name_ja, company_name_en, postal_code, address_ja, address_en, phone) values (2,'a','b','290-0051','c','d','1')")).rejects.toThrow();
    await expect(run("update store_settings set t_number = 'T12'")).rejects.toThrow();
  });
});
