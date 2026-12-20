import { hasPermission } from "@/server/auth/session";

// What a person may change in the price file besides the prices (which need product.price.edit): the cost needs
// product.cost.edit (and .view, since the file shows it), the tax rate needs product.manage. The export only has
// the columns the person may import back.
export type PriceAccess = { cost: boolean; tax: boolean };

export const priceAccessOf = (user: Parameters<typeof hasPermission>[0]): PriceAccess => ({
  cost: hasPermission(user, "product.cost.edit") && hasPermission(user, "product.cost.view"),
  tax: hasPermission(user, "product.manage"),
});
