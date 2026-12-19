import type { Discount } from "@/server/sales/calc";

// A discount on the products of one tax rate: yen, or a whole percent (each rate has its own box at the register).
export const off = (rate: number, type: "amount" | "percent", value: number): Discount => ({ type: "rates", rates: [{ rate, type, value }] });
