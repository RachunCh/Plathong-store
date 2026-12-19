import type { ManufacturerReport } from "./manufacturer";
import type { ProductSalesReport } from "./products";
import type { SalesReport } from "./sales";

// One row per day, for the accountant: the sales, the total, the discount, the tax of each rate
// and the payment methods. Plain figures (yen), so a spreadsheet can add them up. Numbers never
// start with =, +, - or @, and text cells are quoted, so a spreadsheet can't run anything.
const cell = (value: string | number) => {
  const text = String(value);
  return `"${text.replace(/"/g, '""')}"`;
};

export function salesReportCsv(report: SalesReport): string {
  const rates = [...new Set([...report.taxRates.map((row) => row.rate), ...report.days.flatMap((day) => Object.keys(day.taxByRate).map(Number))])].sort((a, b) => b - a);
  const header = [
    "Date",
    "Sales",
    "Total (tax included)",
    "Discount",
    ...rates.map((rate) => `Tax ${rate}%`),
    "Total before tax",
    "Cash",
    "Bank transfer",
    "Cash on delivery",
  ];
  const lines = [header.map(cell).join(",")];
  for (const day of report.days) {
    const tax = rates.map((rate) => day.taxByRate[String(rate)] ?? 0);
    lines.push(
      [
        day.day,
        day.sales,
        day.total,
        day.discount,
        ...tax,
        day.total - tax.reduce((sum, value) => sum + value, 0),
        day.byPayment.cash ?? 0,
        day.byPayment.bank_transfer ?? 0,
        day.byPayment.cod ?? 0,
      ].map(cell).join(","),
    );
  }
  const totalTax = rates.map((rate) => report.taxRates.find((row) => row.rate === rate)?.tax ?? 0);
  lines.push(
    [
      "Total",
      report.summary.sales,
      report.summary.total,
      report.summary.discount,
      ...totalTax,
      report.summary.beforeTax,
      report.payments.find((row) => row.method === "cash")?.total ?? 0,
      report.payments.find((row) => row.method === "bank_transfer")?.total ?? 0,
      report.payments.find((row) => row.method === "cod")?.total ?? 0,
    ].map(cell).join(","),
  );
  // The BOM makes Excel open it as UTF-8.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

// Sales by product, one row per product: the quantity sold (in the product's unit) and its parts, for a spreadsheet.
export function productSalesCsv(report: ProductSalesReport): string {
  const header = ["SKU", "Name (Thai)", "Name (Japanese)", "Quantity sold", "Unit", "Of which free", "Packs sold", "Units sold in sets", "Sales (receipts)", "Sales amount (tax included)"];
  const lines = [header.map(cell).join(",")];
  for (const row of report.rows) {
    lines.push([row.sku, row.nameTh, row.nameJa, row.quantity, row.byWeight ? "kg" : "pcs", row.free, row.packs, row.inSets, row.orders, row.revenue].map(cell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

// What was given for the manufacturer, one row per product: the quantity (in the product's unit) and the orders it was in.
export function manufacturerReportCsv(report: ManufacturerReport): string {
  const header = ["SKU", "Name (Thai)", "Name (Japanese)", "Quantity", "Unit", "Orders"];
  const lines = [header.map(cell).join(",")];
  for (const row of report.products) {
    lines.push([row.sku, row.nameTh, row.nameJa, row.quantity, row.byWeight ? "kg" : "pcs", row.orders].map(cell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
