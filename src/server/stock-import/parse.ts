import ExcelJS from "exceljs";

// Reads an uploaded stock file (Excel .xlsx or CSV) into plain text cells. Nothing in
// the file is ever executed: formulas are read as their saved result.
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_ROWS = 3000;

export type RawRow = {
  // The row number in the spreadsheet, so a message can point at it.
  line: number;
  sku: string;
  barcode: string;
  type: string;
  quantity: string;
  note: string;
  // Only present when the file has these columns (the product columns of the template).
  nameTh?: string;
  nameJa?: string;
  category?: string;
  price?: string;
  cost?: string;
  taxRate?: string;
  soldByWeight?: string;
  lowStock?: string;
  // The pack (second price) of a new product.
  packName?: string;
  packContents?: string;
  packPrice?: string;
  packBarcode?: string;
};

export type FileError =
  | "import_file_type"
  | "import_file_unreadable"
  | "import_empty"
  | "import_too_many_rows"
  | "import_missing_columns";

export type ParseResult = { ok: true; rows: RawRow[] } | { ok: false; error: FileError };

export type Column =
  | "sku" | "barcode" | "type" | "quantity" | "note"
  | "nameTh" | "nameJa" | "category" | "price" | "cost" | "taxRate" | "soldByWeight" | "lowStock"
  | "packName" | "packContents" | "packPrice" | "packBarcode";

// The product columns, optional: a file without them only changes stock.
const PRODUCT_COLUMNS = ["nameTh", "nameJa", "category", "price", "cost", "taxRate", "soldByWeight", "lowStock", "packName", "packContents", "packPrice", "packBarcode"] as const;

// Header names accepted in Thai, Japanese and English (compared in lower case).
const ALIAS_LIST: Record<string, Column> = {
  sku: "sku",
  "รหัสสินค้า": "sku",
  "商品コード": "sku",
  barcode: "barcode",
  jan: "barcode",
  "janコード": "barcode",
  "บาร์โค้ด": "barcode",
  "バーコード": "barcode",
  type: "type",
  "ประเภท": "type",
  "種別": "type",
  "タイプ": "type",
  quantity: "quantity",
  qty: "quantity",
  "จำนวน": "quantity",
  "数量": "quantity",
  note: "note",
  memo: "note",
  remark: "note",
  reason: "note",
  "หมายเหตุ": "note",
  "เหตุผล": "note",
  "メモ": "note",
  "備考": "note",
  "理由": "note",
  "name th": "nameTh",
  "name_th": "nameTh",
  nameth: "nameTh",
  "thai name": "nameTh",
  "ชื่อสินค้า (ไทย)": "nameTh",
  "ชื่อไทย": "nameTh",
  "タイ語名": "nameTh",
  "name ja": "nameJa",
  "name_ja": "nameJa",
  nameja: "nameJa",
  "japanese name": "nameJa",
  "ชื่อสินค้า (ญี่ปุ่น)": "nameJa",
  "ชื่อญี่ปุ่น": "nameJa",
  "日本語名": "nameJa",
  category: "category",
  "หมวดหมู่": "category",
  "カテゴリ": "category",
  "カテゴリー": "category",
  price: "price",
  "standard price": "price",
  "ราคา": "price",
  "価格": "price",
  "販売価格": "price",
  cost: "cost",
  "cost price": "cost",
  "purchase cost": "cost",
  "ราคาทุน": "cost",
  "ต้นทุน": "cost",
  "原価": "cost",
  "仕入原価": "cost",
  "tax rate": "taxRate",
  tax: "taxRate",
  "tax %": "taxRate",
  "tax rate %": "taxRate",
  "อัตราภาษี": "taxRate",
  "税率": "taxRate",
  "sold by weight": "soldByWeight",
  weight: "soldByWeight",
  "ขายตามน้ำหนัก": "soldByWeight",
  "計り売り": "soldByWeight",
  "low stock alert": "lowStock",
  "low stock": "lowStock",
  threshold: "lowStock",
  alert: "lowStock",
  "แจ้งเตือนสต็อกต่ำ": "lowStock",
  "在庫僅少通知": "lowStock",
  "pack name": "packName",
  "pack unit": "packName",
  "หน่วยสินค้า": "packName",
  "パック名": "packName",
  "pack contents": "packContents",
  "pack qty": "packContents",
  "จำนวนในแพ็ค": "packContents",
  "パック入数": "packContents",
  "pack price": "packPrice",
  "ราคาแพ็ค": "packPrice",
  "パック価格": "packPrice",
  "pack barcode": "packBarcode",
  "บาร์โค้ดแพ็ค": "packBarcode",
  "パックバーコード": "packBarcode",
};

export const clean = (value: string) => value.normalize("NFKC").trim().toLowerCase();

// Keys are normalized like the header text (Thai "ำ" changes under NFKC, so a plain
// literal would never match).
const ALIASES = new Map(Object.entries(ALIAS_LIST).map(([key, column]) => [clean(key), column]));

// "รหัสสินค้า / 商品コード (SKU)" -> the part in brackets, else the whole text.
export function columnOf(header: string): Column | null {
  const text = clean(header);
  const inBrackets = text.match(/\(([^()]*)\)\s*$/)?.[1];
  for (const candidate of [inBrackets?.trim(), text]) {
    const column = candidate ? ALIASES.get(candidate) : undefined;
    if (column) return column;
  }
  return null;
}

// Turns a grid of cells (first non-empty row = headers) into rows.
export function gridToRows(grid: string[][]): ParseResult {
  const headerIndex = grid.findIndex((row) => row.some((cell) => cell.trim() !== ""));
  if (headerIndex < 0) return { ok: false, error: "import_empty" };

  const columns = new Map<Column, number>();
  grid[headerIndex].forEach((header, index) => {
    const column = columnOf(header);
    if (column && !columns.has(column)) columns.set(column, index);
  });
  if (!columns.has("type") || !columns.has("quantity") || (!columns.has("sku") && !columns.has("barcode"))) {
    return { ok: false, error: "import_missing_columns" };
  }

  const rows: RawRow[] = [];
  for (let index = headerIndex + 1; index < grid.length; index++) {
    const cells = grid[index];
    if (cells.every((cell) => cell.trim() === "")) continue;
    const at = (column: Column) => (cells[columns.get(column) ?? -1] ?? "").trim();
    const raw: RawRow = {
      line: index + 1,
      sku: at("sku"),
      barcode: at("barcode"),
      type: at("type"),
      quantity: at("quantity"),
      note: at("note"),
    };
    for (const column of PRODUCT_COLUMNS) if (columns.has(column)) raw[column] = at(column);
    rows.push(raw);
    if (rows.length > MAX_ROWS) return { ok: false, error: "import_too_many_rows" };
  }
  return rows.length === 0 ? { ok: false, error: "import_empty" } : { ok: true, rows };
}

// ---- CSV ---------------------------------------------------------------------

// UTF-8 (with or without BOM), else Shift-JIS (what Excel saves as "CSV" in Japan).
function decodeCsv(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
  } catch {
    return new TextDecoder("shift_jis").decode(bytes);
  }
}

export function csvToGrid(source: string): string[][] {
  const firstLine = source.split(/\r\n|\n|\r/, 1)[0] ?? "";
  const delimiter = ([",", "\t", ";"] as const)
    .map((candidate) => [candidate, firstLine.split(candidate).length] as const)
    .sort((a, b) => b[1] - a[1])[0][0];

  const grid: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i++;
      row.push(cell);
      grid.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    grid.push(row);
  }
  return grid;
}

// ---- Excel -------------------------------------------------------------------

// An .xlsx is a zip file. Refuse one that would unpack to something huge ("zip bomb")
// by reading the sizes written in its table of contents, before opening it.
export function zipLooksSafe(bytes: Uint8Array, maxTotal = 50 * 1024 * 1024, maxEntries = 500): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return false;
  const entries = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  if (entries > maxEntries) return false;

  let total = 0;
  for (let i = 0; i < entries; i++) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) return false;
    total += view.getUint32(offset + 24, true);
    if (total > maxTotal) return false;
    offset += 46 + view.getUint16(offset + 28, true) + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
  }
  return true;
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    if (value instanceof Date) return "";
    if ("richText" in value) return value.richText.map((part) => part.text).join("");
    if ("result" in value) return cellText(value.result as ExcelJS.CellValue); // formula: saved result only
    if ("text" in value) return String(value.text);
    return "";
  }
  return String(value);
}

async function xlsxToGrid(bytes: Uint8Array): Promise<string[][]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];
  const grid: string[][] = [];
  sheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const cells: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
      cells[columnNumber - 1] = cellText(cell.value);
    });
    grid[rowNumber - 1] = Array.from(cells, (cell) => cell ?? "");
  });
  return Array.from(grid, (row) => row ?? []);
}

// The cells of an uploaded Excel (first sheet) or CSV file, as plain text. Shared by the stock import and the
// price update, so both read files with the same safety checks.
export async function readGrid(fileName: string, bytes: Uint8Array): Promise<{ ok: true; grid: string[][] } | { ok: false; error: FileError }> {
  const extension = fileName.toLowerCase().split(".").pop();
  try {
    if (extension === "xlsx") {
      const isZip = bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
      if (!isZip || !zipLooksSafe(bytes)) return { ok: false, error: "import_file_unreadable" };
      return { ok: true, grid: await xlsxToGrid(bytes) };
    }
    if (extension === "csv" || extension === "txt") {
      return { ok: true, grid: csvToGrid(decodeCsv(bytes)) };
    }
    return { ok: false, error: "import_file_type" };
  } catch {
    return { ok: false, error: "import_file_unreadable" };
  }
}

export async function parseImportFile(fileName: string, bytes: Uint8Array): Promise<ParseResult> {
  const read = await readGrid(fileName, bytes);
  return read.ok ? gridToRows(read.grid) : read;
}
