import type { FileError } from "@/server/stock-import/parse";
import { clean, columnOf } from "@/server/stock-import/parse";
import { MAX_PRICE_ROWS } from "./columns";

// Reads the price file's cells into rows. Which columns the file has decides what it may change: a column that is
// not there is left alone, and an empty cell means "leave this price as it is".

export type RawPriceRow = {
  // The row number in the spreadsheet, so a message can point at it.
  line: number;
  sku: string;
  taxRate?: string;
  price?: string;
  cost?: string;
  packPrice?: string;
  // Group price cells by the group's name as normalized (lower case, NFKC).
  groupPrices: Record<string, string>;
  // The same for the pack's special prices.
  packGroupPrices: Record<string, string>;
};

export type PriceFile = {
  rows: RawPriceRow[];
  has: { taxRate: boolean; price: boolean; cost: boolean; packPrice: boolean };
  // The groups the file has a column for (normalized names).
  groups: string[];
  // The groups the file has a pack price column for (normalized names).
  packGroups: string[];
};

export type PriceFileError = FileError | "price_update_no_columns" | "price_update_missing_sku";

// "ราคากลุ่ม / グループ価格 (Group price: Wholesale (A))" -> "wholesale (a)". The name may itself contain brackets.
function groupNameIn(header: string, label: string, plain: RegExp): string | null {
  const text = clean(header);
  const marked = text.indexOf(`(${label}:`);
  if (marked >= 0) {
    const close = text.lastIndexOf(")");
    const name = text.slice(marked + label.length + 2, close > marked ? close : undefined).trim();
    return name === "" ? null : name;
  }
  const match = text.match(plain);
  return match ? match[1].trim() : null;
}

export const groupOfHeader = (header: string) => groupNameIn(header, "group price", /^(?:group price|ราคากลุ่ม|グループ価格)\s*[:：]\s*(.+)$/);
export const packGroupOfHeader = (header: string) => groupNameIn(header, "pack group price", /^(?:pack group price|ราคาแพ็คกลุ่ม|パックグループ価格)\s*[:：]\s*(.+)$/);

export function gridToPriceRows(grid: string[][]): { ok: true; file: PriceFile } | { ok: false; error: PriceFileError } {
  const headerIndex = grid.findIndex((row) => row.some((cell) => cell.trim() !== ""));
  if (headerIndex < 0) return { ok: false, error: "import_empty" };

  const columns = new Map<"sku" | "taxRate" | "price" | "cost" | "packPrice", number>();
  const groupColumns = new Map<string, number>();
  const packGroupColumns = new Map<string, number>();
  grid[headerIndex].forEach((header, index) => {
    const packGroup = packGroupOfHeader(header);
    if (packGroup) {
      if (!packGroupColumns.has(packGroup)) packGroupColumns.set(packGroup, index);
      return;
    }
    const group = groupOfHeader(header);
    if (group) {
      if (!groupColumns.has(group)) groupColumns.set(group, index);
      return;
    }
    const column = columnOf(header);
    if ((column === "sku" || column === "taxRate" || column === "price" || column === "cost" || column === "packPrice") && !columns.has(column)) columns.set(column, index);
  });
  if (!columns.has("sku")) return { ok: false, error: "price_update_missing_sku" };
  const has = { taxRate: columns.has("taxRate"), price: columns.has("price"), cost: columns.has("cost"), packPrice: columns.has("packPrice") };
  if (!has.taxRate && !has.price && !has.cost && !has.packPrice && groupColumns.size === 0 && packGroupColumns.size === 0) return { ok: false, error: "price_update_no_columns" };

  const rows: RawPriceRow[] = [];
  for (let index = headerIndex + 1; index < grid.length; index++) {
    const cells = grid[index];
    if (cells.every((cell) => cell.trim() === "")) continue;
    const at = (column: "sku" | "taxRate" | "price" | "cost" | "packPrice") => (cells[columns.get(column) ?? -1] ?? "").trim();
    const row: RawPriceRow = { line: index + 1, sku: at("sku"), groupPrices: {}, packGroupPrices: {} };
    if (has.taxRate) row.taxRate = at("taxRate");
    if (has.price) row.price = at("price");
    if (has.cost) row.cost = at("cost");
    if (has.packPrice) row.packPrice = at("packPrice");
    for (const [group, column] of groupColumns) row.groupPrices[group] = (cells[column] ?? "").trim();
    for (const [group, column] of packGroupColumns) row.packGroupPrices[group] = (cells[column] ?? "").trim();
    rows.push(row);
    if (rows.length > MAX_PRICE_ROWS) return { ok: false, error: "import_too_many_rows" };
  }
  return rows.length === 0 ? { ok: false, error: "import_empty" } : { ok: true, file: { rows, has, groups: [...groupColumns.keys()], packGroups: [...packGroupColumns.keys()] } };
}
