import { z } from "zod";
import { MAX_LINES, MAX_QUANTITY, MAX_SUBTOTAL } from "./calc";
import { FREE_REASONS } from "./free";
import { CARRIERS, FEE_CODES, MAX_PARCELS, PARCEL_KINDS } from "./delivery";

// What the register sends to pay. It never contains a price or a total: those are worked
// out on the server. Further rules (stock, decimals ...) are checked there too.
const lines = z
  .array(z.object({ productId: z.uuid(), packId: z.uuid().nullable().optional(), free: z.boolean().optional(), quantity: z.number().positive().max(MAX_QUANTITY) }))
  .max(MAX_LINES);

// The sets bought: which set and how many (never a price).
const sets = z.array(z.object({ setId: z.uuid(), quantity: z.number().positive().max(MAX_QUANTITY) })).max(MAX_LINES);

// A discount per tax rate (8% and 10% each have their own box): yen, or a whole percent.
const rateDiscount = z.discriminatedUnion("type", [
  z.object({ rate: z.number().min(0).max(100), type: z.literal("amount"), value: z.number().int().min(1).max(MAX_SUBTOTAL) }),
  z.object({ rate: z.number().min(0).max(100), type: z.literal("percent"), value: z.number().int().min(1).max(100) }),
]);
const discount = z.discriminatedUnion("type", [
  z.object({ type: z.literal("none") }),
  z.object({ type: z.literal("rates"), rates: z.array(rateDiscount).max(10) }),
]);
// Why a discount was given: required when there is one (checked on the server).
const discountNote = z.string().max(300).optional();
// A note for the customer, printed on the A4 delivery note (optional).
const printNote = z.string().max(300).optional();

const fees = z
  .array(z.object({ code: z.enum(FEE_CODES), amount: z.number().int().min(1).max(MAX_SUBTOTAL) }))
  .max(FEE_CODES.length);

// The parcels of a home delivery (at most 20): type, delivery fee and, for cool and freeze, an additional fee.
// Which type may have an additional fee is checked on the server.
const parcels = z
  .array(
    z.object({
      kind: z.enum(PARCEL_KINDS),
      deliveryFee: z.number().int().min(1).max(MAX_SUBTOTAL),
      extraFee: z.number().int().min(1).max(MAX_SUBTOTAL).nullable().optional(),
    }),
  )
  .max(MAX_PARCELS);

// Free text is length-limited here; the server checks the content when it pays.
const recipient = z.object({
  name: z.string().max(200),
  phone: z.string().max(40),
  postalCode: z.string().max(20),
  address: z.string().max(600),
});

const fulfillment = z.discriminatedUnion("type", [
  z.object({ type: z.literal("pickup") }),
  z.object({ type: z.literal("delivery"), recipient, carrier: z.enum(CARRIERS) }),
]);

// What the register sends to ask for the prices of the cart (nothing is saved).
export const quoteSchema = z.object({
  // Set by the order editor: the order whose stock is put back when saving.
  editSaleId: z.uuid().optional(),
  lines,
  sets: sets.default([]),
  customerId: z.uuid().nullable(),
  discount,
  fees: fees.default([]),
  parcels: parcels.default([]),
});

export const checkoutSchema = z.object({
  requestId: z.uuid(),
  lines,
  sets: sets.default([]),
  customerId: z.uuid().nullable(),
  discount,
  discountNote,
  printNote,
  free: z.object({ reason: z.enum(FREE_REASONS), note: z.string().max(300) }).nullable().optional(),
  fulfillment: fulfillment.default({ type: "pickup" }),
  fees: fees.default([]),
  parcels: parcels.default([]),
  payment: z.discriminatedUnion("method", [
    z.object({ method: z.literal("cash"), cashReceived: z.number().int().min(0).max(MAX_SUBTOTAL * 10) }),
    z.object({ method: z.literal("bank_transfer") }),
    z.object({ method: z.literal("cod") }),
  ]),
}).refine((request) => request.lines.length + request.sets.length > 0, { path: ["lines"] });

// What the order editor sends to save a change (the delivery and the customer stay as they are).
export const editSchema = z.object({
  saleId: z.uuid(),
  lines,
  sets: sets.default([]),
  discount,
  discountNote,
  printNote,
  free: z.object({ reason: z.enum(FREE_REASONS), note: z.string().max(300) }).nullable().optional(),
  fees: fees.default([]),
  parcels: parcels.default([]),
}).refine((request) => request.lines.length + request.sets.length > 0, { path: ["lines"] });

export type CheckoutRequest = z.infer<typeof checkoutSchema>;
