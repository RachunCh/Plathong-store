"use server";

import { guard } from "@/server/action-helpers";
import { hasPermission } from "@/server/auth/session";
import { writeAuditLog } from "@/server/audit";
import type { Lang } from "@/lib/language";
import { type MessageCode, text } from "@/server/messages";
import { MAX_FILE_BYTES, type RawRow, parseImportFile } from "./parse";
import type { PlanRow } from "./plan";
import { summarize } from "./plan";
import { applyImport, previewImport } from "./service";

// One row as the screen shows it.
export type ImportRowView = {
  line: number;
  sku: string;
  name: string | null;
  mode: "stock_in" | "adjustment" | null;
  // A new product (its row creates it).
  isNew: boolean;
  price: number | null;
  // The new product's pack, as "กล่อง (10) ¥3,000".
  pack: string | null;
  quantity: number | null;
  before: number | null;
  after: number | null;
  note: string | null;
  status: "ok" | "unchanged" | "error";
  message: string | null;
};

export type ImportResponse =
  | { status: "error"; message: string }
  | {
      status: "preview";
      fileName: string;
      rows: ImportRowView[];
      counts: { total: number; created: number; ok: number; unchanged: number; errors: number };
      // Set when a confirmation was refused because the file no longer passes.
      message: string | null;
    }
  | { status: "applied"; message: string; applied: number; created: number; unchanged: number };

function view(plan: PlanRow[], lang: Lang): ImportRowView[] {
  return plan.map((row) => ({
    line: row.line,
    sku: row.product?.sku ?? row.typedKey,
    name: row.product
      ? lang === "th" ? row.product.nameTh : row.product.nameJa
      : row.newProduct ? (lang === "th" ? row.newProduct.nameTh : row.newProduct.nameJa) : null,
    mode: row.mode,
    isNew: row.newProduct !== null,
    price: row.newProduct?.standardPrice ?? null,
    pack: row.newProduct?.pack
      ? `${lang === "th" ? row.newProduct.pack.nameTh : row.newProduct.pack.nameJa} (${row.newProduct.pack.contents}${row.newProduct.soldByWeight ? " kg" : ""}) ¥${row.newProduct.pack.price.toLocaleString("ja-JP")}`
      : null,
    quantity: row.quantity,
    before: row.before,
    after: row.after,
    note: row.note,
    status: row.status,
    message: row.message ? text(lang, row.message) : null,
  }));
}

const fail = (lang: Lang, code: MessageCode): ImportResponse => ({ status: "error", message: text(lang, code) });

async function readFile(formData: FormData, lang: Lang) {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return fail(lang, "import_no_file");
  if (file.size > MAX_FILE_BYTES) return fail(lang, "import_file_too_big");

  const parsed = await parseImportFile(file.name, new Uint8Array(await file.arrayBuffer()));
  if (!parsed.ok) return fail(lang, parsed.error);
  return { fileName: file.name.slice(0, 200), rows: parsed.rows satisfies RawRow[] };
}

// Creating a product takes the same permissions as the Add product form: it sets a price and a cost.
const canCreateProducts = (user: Parameters<typeof hasPermission>[0]) =>
  hasPermission(user, "product.manage") && hasPermission(user, "product.price.edit") && hasPermission(user, "product.cost.edit");

// Step 1: read the file and show what it would do. Nothing is saved.
export async function previewStockImport(formData: FormData): Promise<ImportResponse> {
  const { user, denied } = await guard("inventory.adjust");
  if (denied) return { status: "error", message: denied.message };
  const lang = user.preferredLanguage;

  const file = await readFile(formData, lang);
  if ("status" in file) return file;

  const { plan, counts } = await previewImport(file.rows, canCreateProducts(user));
  return { status: "preview", fileName: file.fileName, rows: view(plan, lang), counts, message: null };
}

// Step 2: the person confirmed. The file is read and checked again from scratch, so
// nothing that came back from the preview is trusted.
export async function applyStockImport(formData: FormData): Promise<ImportResponse> {
  const { user, denied } = await guard("inventory.adjust");
  if (denied) return { status: "error", message: denied.message };
  const lang = user.preferredLanguage;

  const file = await readFile(formData, lang);
  if ("status" in file) return file;

  const result = await applyImport(file.rows, user.id, canCreateProducts(user));
  if (!result.ok) {
    return {
      status: "preview",
      fileName: file.fileName,
      rows: view(result.plan, lang),
      counts: summarize(result.plan),
      message: text(lang, result.conflict ? "import_conflict" : "import_has_errors"),
    };
  }
  if (result.applied === 0) return fail(lang, "import_nothing_to_do");

  // Each new product is recorded like one added by hand (who, and what it was created with).
  for (const row of result.plan) {
    if (row.status !== "ok" || !row.newProduct || !row.createdId) continue;
    // The cost is kept out of the general entry and logged on its own, like on the form.
    const { costPrice, pack, ...details } = row.newProduct;
    await writeAuditLog({
      actorId: user.id,
      action: "product.create",
      entityType: "product",
      entityId: row.createdId,
      afterData: {
        ...details,
        pack: pack ? { packNameId: pack.packNameId, contents: pack.contents, price: pack.price, barcode: pack.barcode } : null,
        isActive: true,
        openingStock: row.after,
      },
    });
    await writeAuditLog({
      actorId: user.id,
      action: "product.cost_update",
      entityType: "product",
      entityId: row.createdId,
      beforeData: { costPrice: null },
      afterData: { costPrice },
    });
  }
  await writeAuditLog({
    actorId: user.id,
    action: "inventory.import",
    entityType: "stock",
    afterData: {
      fileName: file.fileName,
      rows: result.plan.length,
      applied: result.applied,
      created: result.created,
      unchanged: result.unchanged,
    },
  });

  // No revalidatePath here on purpose: it would also re-draw the import page and replace its result
  // message. The products list is rendered fresh on every visit.
  return {
    status: "applied",
    message: text(lang, "import_done"),
    applied: result.applied,
    created: result.created,
    unchanged: result.unchanged,
  };
}
