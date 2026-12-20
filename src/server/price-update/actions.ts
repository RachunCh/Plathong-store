"use server";

import { guard } from "@/server/action-helpers";
import { writeAuditLog } from "@/server/audit";
import type { Lang } from "@/lib/language";
import { type MessageCode, text } from "@/server/messages";
import { MAX_FILE_BYTES, readGrid } from "@/server/stock-import/parse";
import { type PriceFile, gridToPriceRows } from "./parse";
import type { PriceChange, PricePlanRow } from "./plan";
import { summarizePrices } from "./plan";
import { priceAccessOf } from "./access";
import { applyPrices, previewPrices } from "./service";

// One changed price as the screen shows it.
export type PriceChangeView = { label: string; before: string | null; after: string };

export type PriceRowView = {
  line: number;
  sku: string;
  name: string | null;
  changes: PriceChangeView[];
  status: "ok" | "unchanged" | "error";
  message: string | null;
};

export type PriceResponse =
  | { status: "error"; message: string }
  | {
      status: "preview";
      fileName: string;
      rows: PriceRowView[];
      counts: { total: number; ok: number; unchanged: number; errors: number };
      // Set when a confirmation was refused because the file no longer passes.
      message: string | null;
    }
  | { status: "applied"; message: string; applied: number; unchanged: number };

const yen = (value: number | null) => (value === null ? null : `¥${value.toLocaleString("ja-JP")}`);

function labelOf(change: PriceChange, lang: Lang): string {
  const ja = lang === "ja";
  switch (change.field) {
    case "taxRate": return ja ? "税率 (Tax rate)" : "อัตราภาษี (Tax rate)";
    case "price": return ja ? "販売価格 (Price)" : "ราคาขาย (Price)";
    case "cost": return ja ? "仕入原価 (Cost)" : "ราคาทุน (Cost)";
    case "packPrice": return ja ? "パック価格 (Pack price)" : "ราคาแพ็ค (Pack price)";
    case "packGroupPrice": return `${ja ? "パックグループ価格" : "ราคาแพ็คกลุ่ม"} (${change.group})`;
    case "groupPrice": return `${ja ? "グループ価格" : "ราคากลุ่ม"} (${change.group})`;
  }
}

function view(plan: PricePlanRow[], lang: Lang): PriceRowView[] {
  return plan.map((row) => ({
    line: row.line,
    sku: row.product?.sku ?? row.sku,
    name: row.product ? (lang === "th" ? row.product.nameTh : row.product.nameJa) : null,
    changes: row.changes.map((change) => ({
      label: labelOf(change, lang),
      before: change.field === "taxRate" ? (change.before === null ? null : `${change.before}%`) : yen(change.before),
      after: change.field === "taxRate" ? `${change.after}%` : yen(change.after)!,
    })),
    status: row.status,
    message: row.message ? text(lang, row.message) : null,
  }));
}

const fail = (lang: Lang, code: MessageCode, detail?: string): PriceResponse => ({
  status: "error",
  message: detail ? `${text(lang, code)} ${detail}` : text(lang, code),
});

async function readFile(formData: FormData, lang: Lang): Promise<PriceResponse | { fileName: string; file: PriceFile }> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return fail(lang, "import_no_file");
  if (file.size > MAX_FILE_BYTES) return fail(lang, "import_file_too_big");

  const read = await readGrid(file.name, new Uint8Array(await file.arrayBuffer()));
  if (!read.ok) return fail(lang, read.error);
  const parsed = gridToPriceRows(read.grid);
  if (!parsed.ok) return fail(lang, parsed.error);
  return { fileName: file.name.slice(0, 200), file: parsed.file };
}

// Step 1: read the file and show what it would change. Nothing is saved.
export async function previewPriceUpdate(formData: FormData): Promise<PriceResponse> {
  const { user, denied } = await guard("product.price.edit");
  if (denied) return { status: "error", message: denied.message };
  const lang = user.preferredLanguage;

  const read = await readFile(formData, lang);
  if ("status" in read) return read;

  const result = await previewPrices(read.file, priceAccessOf(user));
  if (!result.ok) return fail(lang, result.error, result.detail);
  return { status: "preview", fileName: read.fileName, rows: view(result.plan, lang), counts: result.counts, message: null };
}

// Step 2: the person confirmed. The file is read and checked again from scratch, so nothing that came back
// from the preview is trusted.
export async function applyPriceUpdate(formData: FormData): Promise<PriceResponse> {
  const { user, denied } = await guard("product.price.edit");
  if (denied) return { status: "error", message: denied.message };
  const lang = user.preferredLanguage;

  const read = await readFile(formData, lang);
  if ("status" in read) return read;

  const result = await applyPrices(read.file, priceAccessOf(user));
  if ("error" in result) return fail(lang, result.error, result.detail);
  if (!result.ok) {
    return {
      status: "preview",
      fileName: read.fileName,
      rows: view(result.plan, lang),
      counts: summarizePrices(result.plan),
      message: text(lang, "import_has_errors"),
    };
  }
  if (result.applied === 0) return fail(lang, "price_update_nothing_to_do");

  // Each product is recorded like a price change made on its edit page. The cost is kept out of the general
  // entry and logged on its own.
  for (const row of result.plan) {
    if (row.status !== "ok" || !row.product) continue;
    const who = { sku: row.product.sku, nameTh: row.product.nameTh };
    const before: Record<string, unknown> = { ...who };
    const after: Record<string, unknown> = { ...who };
    const beforeGroups: Record<string, number | null> = {};
    const afterGroups: Record<string, number> = {};
    const beforePackGroups: Record<string, number | null> = {};
    const afterPackGroups: Record<string, number> = {};
    for (const change of row.changes) {
      if (change.field === "taxRate") {
        before.taxRate = change.before;
        after.taxRate = change.after;
      } else if (change.field === "price") {
        before.standardPrice = change.before;
        after.standardPrice = change.after;
      } else if (change.field === "packPrice") {
        before.packPrice = change.before;
        after.packPrice = change.after;
      } else if (change.field === "packGroupPrice") {
        beforePackGroups[change.group] = change.before;
        afterPackGroups[change.group] = change.after;
      } else if (change.field === "groupPrice") {
        beforeGroups[change.group] = change.before;
        afterGroups[change.group] = change.after;
      }
    }
    if (Object.keys(afterGroups).length > 0) {
      before.groupPrices = beforeGroups;
      after.groupPrices = afterGroups;
    }
    if (Object.keys(afterPackGroups).length > 0) {
      before.packGroupPrices = beforePackGroups;
      after.packGroupPrices = afterPackGroups;
    }
    if (Object.keys(after).length > Object.keys(who).length) {
      await writeAuditLog({ actorId: user.id, action: "product.price_update", entityType: "product", entityId: row.product.id, beforeData: before, afterData: after });
    }
    const cost = row.changes.find((change) => change.field === "cost");
    if (cost) {
      await writeAuditLog({
        actorId: user.id,
        action: "product.cost_update",
        entityType: "product",
        entityId: row.product.id,
        beforeData: { ...who, costPrice: cost.before },
        afterData: { ...who, costPrice: cost.after },
      });
    }
  }
  await writeAuditLog({
    actorId: user.id,
    action: "product.price_import",
    entityType: "product",
    afterData: { fileName: read.fileName, rows: result.plan.length, updated: result.applied, unchanged: result.unchanged },
  });

  // No revalidatePath on purpose: it would also re-draw this page and replace its result message. The products
  // list is rendered fresh on every visit.
  return { status: "applied", message: text(lang, "price_update_done"), applied: result.applied, unchanged: result.unchanged };
}
