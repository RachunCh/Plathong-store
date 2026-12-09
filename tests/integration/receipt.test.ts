import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, run } from "../support/db-helpers";
import { addProduct, addUser } from "../support/fixtures";
import { checkout } from "@/server/sales/checkout";
import { getReceipt } from "@/server/sales/receipt";

beforeEach(async () => {
  await resetDatabase();
  await run(
    "update store_settings set company_name_ja = '株式会社 テスト', company_name_en = 'Test Co.'",
  );
});

async function sell(actorId: string, overrides: Record<string, unknown> = {}) {
  const food = await addProduct({ price: 540, stock: 10, taxPercentage: 8, nameJa: "米", nameTh: "ข้าว" });
  const result = await checkout({
    requestId: randomUUID(),
    lines: [{ productId: food, quantity: 2 }],
    customerId: null,
    discount: { type: "none" },
    payment: { method: "cash", cashReceived: 2000 },
    actorId,
    ...overrides,
  } as never);
  if (!result.ok) throw new Error(result.error);
  return result.saleId;
}

describe("getReceipt", () => {
  it("returns what is printed: store, lines, tax per rate, payment", async () => {
    const cashier = (await addUser({ role: "staff" })).id;
    const saleId = await sell(cashier);
    const receipt = await getReceipt(saleId);

    expect(receipt).toMatchObject({
      status: "completed", subtotal: 1080, total: 1080, paymentMethod: "cash", cashReceived: 2000, changeGiven: 920, delivery: null,
      store: { companyNameJa: "株式会社 テスト", tNumber: "T9040001055774" },
    });
    expect(receipt?.items).toEqual([expect.objectContaining({ nameJa: "米", nameTh: "ข้าว", quantity: 2, unitPrice: 540, lineTotal: 1080, ratePercentage: "8.00" })]);
    expect(receipt?.taxLines).toEqual([{ ratePercentage: "8.00", taxableIncl: 1080, taxAmount: 80 }]);
    expect(receipt?.receiptNumber).toMatch(/^\d{4}-000001$/);
  });

  it("says which lines were weighed (kg), so the paper shows 0.435 kg x price per kg", async () => {
    const cashier = (await addUser({ role: "staff" })).id;
    const veg = await addProduct({ price: 200, stock: 10, taxPercentage: 8, soldByWeight: true, nameJa: "ほうれん草", nameTh: "ผักโขม" });
    const result = await checkout({
      requestId: randomUUID(), lines: [{ productId: veg, quantity: 0.435 }], customerId: null,
      discount: { type: "none" }, payment: { method: "bank_transfer" }, actorId: cashier,
    } as never);
    if (!result.ok) throw new Error(result.error);
    expect((await getReceipt(result.saleId))?.items).toEqual([
      expect.objectContaining({ nameJa: "ほうれん草", quantity: 0.435, soldByWeight: true, unitPrice: 200, lineTotal: 87 }),
    ]);
  });

  it("returns only the printed fields, never who made the sale or internal ids", async () => {
    const saleId = await sell((await addUser({ role: "staff" })).id);
    const keys = Object.keys((await getReceipt(saleId)) ?? {});
    expect(keys).not.toContain("createdBy");
    expect(keys).not.toContain("requestId");
    expect(keys).not.toContain("customerId");
  });

  it("includes the recipient, carrier and the charges of a delivery", async () => {
    const cashier = (await addUser({ role: "staff" })).id;
    const saleId = await sell(cashier, {
      payment: { method: "cod" },
      fulfillment: { type: "delivery", carrier: "yamato", recipient: { name: "IIDA", phone: "0436-23-1542", postalCode: "2900051", address: "千葉県市原市" } },
      fees: [{ code: "shipping", amount: 990 }],
    });
    const receipt = await getReceipt(saleId);
    expect(receipt?.delivery).toEqual({ name: "IIDA", phone: "0436231542", postalCode: "290-0051", address: "千葉県市原市", carrier: "yamato", trackingNumber: null });
    expect(receipt?.fees).toEqual([expect.objectContaining({ nameJa: "送料", amount: 990, ratePercentage: "10.00" })]);
    expect(receipt?.paymentMethod).toBe("cod");
  });

  it("is null for a sale that does not exist, and has no store block when none is set", async () => {
    expect(await getReceipt(randomUUID())).toBeNull();
    const saleId = await sell((await addUser({ role: "staff" })).id);
    await run("delete from store_settings");
    expect((await getReceipt(saleId))?.store).toBeNull();
  });
});
