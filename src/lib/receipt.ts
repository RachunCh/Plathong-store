// Pure formatting for the printed receipt and delivery note.

export const yen = (value: number) => `¥${value.toLocaleString("ja-JP")}`;

// 2 -> "2", 0.786 -> "0.786", 1.5 -> "1.5"
export function formatQuantity(quantity: number): string {
  if (Number.isInteger(quantity)) return String(quantity);
  return quantity.toFixed(3).replace(/0+$/, "");
}

// "8.00" -> "8", "10.00" -> "10"
export function formatRate(percentage: string | number): string {
  return String(Number(percentage));
}

// Shop time, so a receipt reads the same wherever the server runs. 2026/05/14 09:05
const dateTime = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatTokyoDateTime(value: Date | string): string {
  return dateTime.format(new Date(value));
}

export type TaxLineInput = { ratePercentage: string | number; taxableIncl: number; taxAmount: number };

// One row per rate, the highest rate first, with the amount before tax (税抜).
export function taxSummary(lines: TaxLineInput[]) {
  return [...lines]
    .sort((a, b) => Number(b.ratePercentage) - Number(a.ratePercentage))
    .map((line) => ({
      rate: formatRate(line.ratePercentage),
      excl: line.taxableIncl - line.taxAmount,
      tax: line.taxAmount,
      incl: line.taxableIncl,
    }));
}
