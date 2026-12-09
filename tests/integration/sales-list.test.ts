import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, rows, run } from "../support/db-helpers";
import { addUser } from "../support/fixtures";
import { PAGE_SIZE, listSales, suggestSales } from "@/server/sales/list";
import { parseSaleFilter, type SaleListParams } from "@/server/sales/list-filter";

let userId: string;
beforeEach(async () => {
  await resetDatabase();
  userId = (await addUser({ role: "staff" })).id;
});

type Seed = {
  receipt: string;
  at: string;
  customer?: string | null;
  payment?: "cash" | "bank_transfer" | "cod";
  delivery?: { name: string; status: "preparing" | "shipped" | "delivered"; tracking?: string | null } | null;
  cancelled?: boolean;
  total?: number;
};

// Sales written straight into the table, so the tests can choose the time and the state.
async function addSale(seed: Seed) {
  const total = seed.total ?? 1000;
  const payment = seed.payment ?? (seed.delivery ? "bank_transfer" : "cash");
  const delivery = seed.delivery;
  const [row] = await rows<{ id: string }>(
    `insert into sales (receipt_number, status, customer_name, subtotal, total, payment_method, cash_received, change_given, fulfillment,
       delivery_name, delivery_phone, delivery_postal_code, delivery_address, carrier, tracking_number, delivery_status, created_by, created_at,
       cancelled_at, cancelled_by, cancel_reason)
     values ($1, $2, $3, $4, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20) returning id`,
    [
      seed.receipt, seed.cancelled ? "cancelled" : "completed", seed.customer ?? null, total, payment,
      payment === "cash" ? total : null, payment === "cash" ? 0 : null,
      delivery ? "delivery" : "pickup",
      delivery ? delivery.name : null, delivery ? "0436231542" : null, delivery ? "290-0051" : null, delivery ? "千葉県市原市" : null,
      delivery ? "yamato" : null, delivery?.tracking ?? null, delivery ? delivery.status : null,
      userId, seed.at,
      seed.cancelled ? seed.at : null, seed.cancelled ? userId : null, seed.cancelled ? "mistake" : null,
    ],
  );
  return row.id;
}

const list = (params: Partial<SaleListParams> = {}, page = 1) => listSales(parseSaleFilter(params, page));
const receipts = async (params: Partial<SaleListParams> = {}) => (await list(params)).rows.map((row) => row.receiptNumber);

describe("listSales", () => {
  it("lists the newest first and counts them all", async () => {
    await addSale({ receipt: "2026-000001", at: "2026-12-01T03:00:00Z" });
    await addSale({ receipt: "2026-000002", at: "2026-12-03T03:00:00Z" });
    await addSale({ receipt: "2026-000003", at: "2026-12-02T03:00:00Z" });
    const result = await list();
    expect(result.total).toBe(3);
    expect(result.rows.map((row) => row.receiptNumber)).toEqual(["2026-000002", "2026-000003", "2026-000001"]);
  });

  it("returns only what the list shows: no phone, address, user or request ids", async () => {
    await addSale({ receipt: "2026-000001", at: "2026-12-01T03:00:00Z", customer: "Somchai", delivery: { name: "IIDA", status: "preparing" } });
    const [row] = (await list()).rows;
    expect(Object.keys(row).sort()).toEqual(
      ["carrier", "createdAt", "deliveryStatus", "fulfillment", "id", "name", "paymentMethod", "receiptNumber", "status", "total", "trackingNumber"],
    );
    expect(row.name).toBe("Somchai");
  });

  it("pages in a stable order: no row repeated or skipped, even at the same second", async () => {
    for (let i = 1; i <= PAGE_SIZE + 5; i += 1) {
      await addSale({ receipt: `2026-${String(i).padStart(6, "0")}`, at: i > 10 ? "2026-12-05T03:00:00Z" : "2026-12-01T03:00:00Z" });
    }
    const first = (await list({}, 1)).rows.map((row) => row.id);
    const second = (await list({}, 2)).rows.map((row) => row.id);
    expect(first).toHaveLength(PAGE_SIZE);
    expect(second).toHaveLength(5);
    expect(new Set([...first, ...second]).size).toBe(PAGE_SIZE + 5);
  });

  it("filters by day in Japan time, both ends included", async () => {
    await addSale({ receipt: "A", at: "2026-11-30T14:59:59Z" }); // 23:59:59 on 11/30 in Tokyo
    await addSale({ receipt: "B", at: "2026-11-30T15:00:00Z" }); // 00:00 on 12/1
    await addSale({ receipt: "C", at: "2026-12-01T14:59:59Z" }); // 23:59:59 on 12/1
    await addSale({ receipt: "D", at: "2026-12-01T15:00:00Z" }); // 00:00 on 12/2
    expect(await receipts({ from: "2026-12-01", to: "2026-12-01" })).toEqual(["C", "B"]);
    expect(await receipts({ from: "2026-12-02" })).toEqual(["D"]);
    expect(await receipts({ to: "2026-11-30" })).toEqual(["A"]);
  });

  it("filters by payment, pickup / delivery, delivery status and cancelled", async () => {
    await addSale({ receipt: "CASH", at: "2026-12-01T01:00:00Z", payment: "cash" });
    await addSale({ receipt: "PREP", at: "2026-12-01T02:00:00Z", delivery: { name: "A", status: "preparing" }, payment: "cod" });
    await addSale({ receipt: "SHIP", at: "2026-12-01T03:00:00Z", delivery: { name: "B", status: "shipped" } });
    await addSale({ receipt: "DONE", at: "2026-12-01T04:00:00Z", delivery: { name: "C", status: "delivered" } });
    await addSale({ receipt: "GONE", at: "2026-12-01T05:00:00Z", delivery: { name: "D", status: "preparing" }, cancelled: true });

    expect(await receipts({ payment: "cod" })).toEqual(["PREP"]);
    expect(await receipts({ kind: "pickup" })).toEqual(["CASH"]);
    expect(await receipts({ kind: "delivery" })).toEqual(["GONE", "DONE", "SHIP", "PREP"]);
    // A cancelled delivery is never "to ship".
    expect(await receipts({ kind: "preparing" })).toEqual(["PREP"]);
    expect(await receipts({ kind: "shipped" })).toEqual(["SHIP"]);
    expect(await receipts({ kind: "delivered" })).toEqual(["DONE"]);
    expect(await receipts({ status: "cancelled" })).toEqual(["GONE"]);
    expect(await receipts({ status: "completed", kind: "delivery" })).toEqual(["DONE", "SHIP", "PREP"]);
  });

  it("searches the receipt number, customer, recipient and tracking number; ignoring case, spaces and full-width", async () => {
    await addSale({ receipt: "2026-000123", at: "2026-12-01T01:00:00Z", customer: "Somchai Jaidee" });
    await addSale({ receipt: "2026-000124", at: "2026-12-01T02:00:00Z", delivery: { name: "IIDA YUPAWAN", status: "shipped", tracking: "123456789012" } });
    await addSale({ receipt: "2026-000125", at: "2026-12-01T03:00:00Z" });
    expect(await receipts({ q: "000123" })).toEqual(["2026-000123"]);
    expect(await receipts({ q: "2026-000" })).toHaveLength(3);
    expect(await receipts({ q: "somchai jaidee" })).toEqual(["2026-000123"]);
    expect(await receipts({ q: "ＳＯＭＣＨＡＩ" })).toEqual(["2026-000123"]);
    expect(await receipts({ q: "iida" })).toEqual(["2026-000124"]);
    expect(await receipts({ q: "1234 5678" })).toEqual(["2026-000124"]);
    expect(await receipts({ q: "nobody" })).toEqual([]);
  });

  it("treats % and _ in the search as plain characters", async () => {
    await addSale({ receipt: "2026-000001", at: "2026-12-01T01:00:00Z", customer: "100% Fan" });
    await addSale({ receipt: "2026-000002", at: "2026-12-01T02:00:00Z", customer: "Other" });
    expect(await receipts({ q: "%" })).toEqual(["2026-000001"]);
    expect(await receipts({ q: "_" })).toEqual([]);
  });
});

describe("suggestSales", () => {
  it("suggests the newest matches, at most 8, with only the fields the popup shows", async () => {
    for (let i = 1; i <= 10; i += 1) {
      await addSale({ receipt: `2026-0000${String(i).padStart(2, "0")}`, at: `2026-12-0${Math.min(i, 9)}T03:00:00Z`, customer: "Somchai" });
    }
    const found = await suggestSales("somchai");
    expect(found).toHaveLength(8);
    expect(Object.keys(found[0]).sort()).toEqual(["createdAt", "id", "name", "receiptNumber", "status", "total"]);
    expect(await suggestSales("")).toEqual([]);
    expect(await suggestSales("   ")).toEqual([]);
  });

  it("finds a sale by the end of its receipt number and says when it is cancelled", async () => {
    await addSale({ receipt: "2026-000777", at: "2026-12-01T01:00:00Z", cancelled: true });
    expect(await suggestSales("777")).toEqual([expect.objectContaining({ receiptNumber: "2026-000777", status: "cancelled" })]);
  });
});

it("is fast enough with a year of sales (the date and receipt number are indexed)", async () => {
  await run(
    `insert into sales (receipt_number, subtotal, total, payment_method, created_by, created_at)
     select '2026-' || lpad(g::text, 6, '0'), 1000, 1000, 'bank_transfer', $1, now() - (g || ' minutes')::interval from generate_series(1, 3000) g`,
    [userId],
  );
  const started = Date.now();
  const result = await list({ q: "002999" });
  expect(result.total).toBe(1);
  expect((await list()).total).toBe(3000);
  expect(Date.now() - started).toBeLessThan(2000);
});
