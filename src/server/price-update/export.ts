import "server-only";

import ExcelJS from "exceljs";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { customerGroups, productGroupPrices, productPackGroupPrices, productPacks, products, taxRates } from "@/db/schema";
import type { PriceAccess } from "./access";
import { PRICE_HEADERS, groupHeader, packGroupHeader } from "./columns";

// The price file: the active products with their tax rate and price fields, and nothing else (no stock,
// category, barcode, photo; the tax rate and cost columns only for people who may import them back). Empty cells are prices the product doesn't have (no cost, no pack, no group price).

export type PriceExport = {
  headers: string[];
  rows: (string | number | null)[][];
  // How many leading columns are for reading only (SKU and the two names).
  readOnly: number;
};

export async function loadPriceExport(access: PriceAccess): Promise<PriceExport> {
  const [groups, rows, packs, groupPrices, packGroupPrices] = await Promise.all([
    db.select({ id: customerGroups.id, name: customerGroups.name }).from(customerGroups).orderBy(asc(customerGroups.sortOrder), asc(customerGroups.name)),
    db
      .select({
        id: products.id,
        sku: products.sku,
        nameTh: products.nameTh,
        nameJa: products.nameJa,
        rate: taxRates.ratePercentage,
        price: products.standardPrice,
        cost: products.costPrice,
      })
      .from(products)
      .innerJoin(taxRates, eq(taxRates.id, products.taxRateId))
      .where(eq(products.isActive, true))
      .orderBy(asc(products.sku)),
    db.select({ productId: productPacks.productId, price: productPacks.price }).from(productPacks).innerJoin(products, and(eq(products.id, productPacks.productId), eq(products.isActive, true))),
    db.select({ productId: productGroupPrices.productId, groupId: productGroupPrices.customerGroupId, price: productGroupPrices.price }).from(productGroupPrices),
    db.select({ productId: productPacks.productId, groupId: productPackGroupPrices.customerGroupId, price: productPackGroupPrices.price }).from(productPackGroupPrices).innerJoin(productPacks, eq(productPacks.id, productPackGroupPrices.packId)),
  ]);

  const packPrice = new Map(packs.map((pack) => [pack.productId, pack.price]));
  const special = new Map(groupPrices.map((entry) => [`${entry.productId}:${entry.groupId}`, entry.price]));

  const packSpecial = new Map(packGroupPrices.map((entry) => [`${entry.productId}:${entry.groupId}`, entry.price]));

  const headers = [
    PRICE_HEADERS.sku,
    PRICE_HEADERS.nameTh,
    PRICE_HEADERS.nameJa,
    ...(access.tax ? [PRICE_HEADERS.taxRate] : []),
    PRICE_HEADERS.price,
    ...(access.cost ? [PRICE_HEADERS.cost] : []),
    PRICE_HEADERS.packPrice,
    ...groups.map((group) => groupHeader(group.name)),
    ...groups.map((group) => packGroupHeader(group.name)),
  ];
  return {
    headers,
    readOnly: 3,
    rows: rows.map((row) => [
      row.sku,
      row.nameTh,
      row.nameJa,
      ...(access.tax ? [Number(row.rate)] : []),
      row.price,
      ...(access.cost ? [row.cost] : []),
      packPrice.get(row.id) ?? null,
      ...groups.map((group) => special.get(`${row.id}:${group.id}`) ?? null),
      ...groups.map((group) => packSpecial.get(`${row.id}:${group.id}`) ?? null),
    ]),
  };
}

// A text cell a spreadsheet could take for a formula is made harmless.
const safeText = (value: string) => (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);

export function priceExportCsv(data: PriceExport): string {
  const cell = (value: string | number | null, index: number) => {
    if (value === null) return '""';
    const text = index >= 1 && index < data.readOnly ? safeText(String(value)) : String(value);
    return `"${text.replace(/"/g, '""')}"`;
  };
  const lines = [data.headers.map((header) => cell(header, -1)).join(",")];
  for (const row of data.rows) lines.push(row.map(cell).join(","));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

const HELP = [
  ["", "ภาษาไทย", "日本語"],
  [
    "วิธีใช้ / 使い方",
    "แก้เฉพาะคอลัมน์อัตราภาษีและราคา (คอลัมน์สีเทาคือชื่อสินค้า ไว้อ่านเท่านั้น ห้ามแก้ SKU) แล้วอัปโหลดไฟล์ที่หน้านี้ ระบบจะแสดงรายการที่เปลี่ยนให้ตรวจสอบก่อนบันทึก",
    "税率と価格の列だけを編集してください（グレーの列は商品名で、閲覧用です。SKUは変更しないでください）。この画面でアップロードすると、保存前に変更内容を確認できます。",
  ],
  [
    "เซลล์ว่าง / 空欄",
    "เซลล์ว่าง = ไม่เปลี่ยนราคานั้น (ไม่ใช่การลบราคา)",
    "空欄＝その価格は変更しません（価格の削除ではありません）。",
  ],
  [
    "ราคา / 価格",
    "เป็นเยนเต็มหน่วย รวมภาษี มากกว่า 0 (ราคาทุนใส่ 0 ได้)",
    "税込の整数（円）で0円より大きい金額（仕入原価は0可）。",
  ],
  [
    "อัตราภาษี / 税率",
    "ใส่ตัวเลข เช่น 8 หรือ 10 ต้องเป็นอัตราที่เปิดใช้งานในระบบ ถ้าไม่มีอัตราใหม่ให้เพิ่มที่หน้าอัตราภาษีก่อน",
    "8 や 10 などの数字。システムで有効な税率のみ使えます。新しい税率は先に税率の画面で追加してください。",
  ],
  [
    "ราคากลุ่ม / グループ価格 (Group price, Pack group price)",
    "หัวคอลัมน์ต้องไม่แก้ (ชื่อกลุ่มต้องตรงกับในระบบ) ถ้าไม่ใส่ ลูกค้ากลุ่มนั้นจ่ายราคามาตรฐาน",
    "列見出しは変更しないでください（グループ名がシステムと一致する必要があります）。未設定の場合、そのグループは標準価格になります。",
  ],
  [
    "ทั้งไฟล์หรือไม่เลย / 全件か全く無しか",
    "ถ้ามีแถวที่ผิดแม้แถวเดียว จะไม่บันทึกอะไรเลย",
    "1行でもエラーがあると、何も保存されません。",
  ],
];

export async function priceExportXlsx(data: PriceExport): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  // The first sheet is the one the update reads.
  const sheet = workbook.addWorksheet("ราคา");
  const header = sheet.addRow(data.headers);
  header.font = { bold: true };
  header.alignment = { wrapText: true, vertical: "middle" };
  for (const row of data.rows) sheet.addRow(row);
  sheet.columns = data.headers.map((_, index) => ({ width: index === 0 ? 20 : index < data.readOnly ? 34 : 26 }));
  sheet.views = [{ state: "frozen", xSplit: 1, ySplit: 1 }];
  const gray = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEEEEE" } } as const;
  for (let column = 1; column <= data.readOnly; column++) {
    sheet.getColumn(column).eachCell((cell) => {
      cell.fill = gray;
    });
  }
  // Prices show with thousands separators; the tax rate (8, 10, 8.5) stays as typed.
  for (let column = data.readOnly + 1; column <= data.headers.length; column++) {
    if (data.headers[column - 1] !== PRICE_HEADERS.taxRate) sheet.getColumn(column).numFmt = "#,##0";
  }

  const help = workbook.addWorksheet("วิธีใช้");
  HELP.forEach((line, index) => {
    const added = help.addRow(line);
    if (index === 0) added.font = { bold: true };
    added.alignment = { wrapText: true, vertical: "top" };
  });
  help.columns = [{ width: 28 }, { width: 70 }, { width: 70 }];
  return (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
}
