import type { MessageCode } from "@/server/messages";
import type { CheckoutError } from "./checkout";
import type { EditError } from "./edit";

// Which message a refusal of the checkout (or of an order edit) shows.
export const CHECKOUT_MESSAGES: Record<CheckoutError, MessageCode> = {
  empty_cart: "sale_empty_cart",
  too_many_lines: "sale_too_many_lines",
  invalid_quantity: "sale_invalid_quantity",
  invalid_price: "sale_invalid_price",
  sale_too_large: "sale_too_large",
  invalid_discount: "sale_invalid_discount",
  discount_too_large: "sale_discount_too_large",
  discount_reason_required: "sale_discount_reason_required",
  product_not_found: "sale_product_missing",
  product_inactive: "sale_product_inactive",
  pack_not_found: "sale_pack_missing",
  set_not_found: "sale_set_missing",
  set_inactive: "sale_set_inactive",
  set_unavailable: "sale_set_unavailable",
  customer_not_found: "sale_customer_missing",
  customer_inactive: "sale_customer_inactive",
  whole_quantity_only: "sale_whole_quantity_only",
  out_of_stock: "sale_out_of_stock",
  cash_too_low: "sale_cash_too_low",
  invalid_delivery: "sale_invalid_delivery",
  invalid_fees: "sale_invalid_fees",
  invalid_parcels: "sale_invalid_parcels",
  cod_requires_delivery: "sale_cod_requires_delivery",
  free_reason_required: "sale_free_reason_required",
  fee_tax_rate_missing: "sale_fee_tax_rate_missing",
};

export const EDIT_MESSAGES: Record<EditError, MessageCode> = {
  ...CHECKOUT_MESSAGES,
  not_found: "not_found",
  sale_not_editable: "sale_not_editable",
};
