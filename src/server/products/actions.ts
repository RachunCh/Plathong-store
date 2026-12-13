"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/server/action-state";
import { errorState, guard } from "@/server/action-helpers";
import { writeAuditLog } from "@/server/audit";
import { hasPermission } from "@/server/auth/session";
import { fieldErrorsFromIssues, text } from "@/server/messages";
import { deleteProductImage, uploadProductImage } from "@/server/storage";
import { checkImage } from "./image";
import { parsePack } from "./pack";
import {
  openingQuantitySchema,
  parseGroupPrices,
  productSchema,
} from "./schema";
import { createProduct, suggestNextSku, updateProduct } from "./service";

const field = (formData: FormData, name: string, max: number) =>
  String(formData.get(name) ?? "").slice(0, max);

// Creates a product, or updates one when the form includes its id. On success
// it redirects to the product list.
export async function saveProduct(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user, denied } = await guard("product.manage");
  if (denied) return denied;
  const lang = user.preferredLanguage;

  const idValue = formData.get("id");
  const id = typeof idValue === "string" && idValue ? idValue : null;
  if (id && !z.uuid().safeParse(id).success) {
    return errorState(lang, "not_found");
  }

  // Prices are a separate permission: without it a product can be edited but its
  // prices are kept, and a new product can't be created at all.
  const canEditPrices = hasPermission(user, "product.price.edit");
  // The cost price has its own permission and is never read or changed without it.
  const canEditCost = hasPermission(user, "product.cost.edit");
  // A new product needs its price AND its cost (the Owner's profit report is worked out from it),
  // so someone who may not set both can't create one.
  if (!id && (!canEditPrices || !canEditCost)) return errorState(lang, "no_permission");

  const submitted: Record<string, string> = {
    sku: field(formData, "sku", 100),
    barcode: field(formData, "barcode", 100),
    nameTh: field(formData, "nameTh", 400),
    nameJa: field(formData, "nameJa", 400),
    categoryId: field(formData, "categoryId", 60),
    taxRateId: field(formData, "taxRateId", 60),
    standardPrice: field(formData, "standardPrice", 20),
    costPrice: canEditCost ? field(formData, "costPrice", 20) : "",
    lowStockThreshold: field(formData, "lowStockThreshold", 20),
    quantity: field(formData, "quantity", 20),
    soldByWeight: formData.get("soldByWeight") === "on" ? "on" : "off",
    isActive: formData.get("isActive") === "on" ? "on" : "off",
  };
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("groupPrice:") && typeof value === "string") {
      submitted[key] = value.slice(0, 20);
    }
  }

  const fieldErrors: Record<string, string> = {};

  const parsed = productSchema.safeParse({
    ...submitted,
    standardPrice: canEditPrices ? submitted.standardPrice : "1",
    // Without the cost permission the cost is neither asked for nor changed (the service keeps it).
    costPrice: canEditCost ? submitted.costPrice : "0",
    soldByWeight: submitted.soldByWeight === "on",
    isActive: submitted.isActive === "on",
  });
  if (!parsed.success) {
    Object.assign(fieldErrors, fieldErrorsFromIssues(parsed.error.issues, lang));
  }

  const quantity = id ? null : openingQuantitySchema.safeParse(submitted.quantity);
  if (quantity && !quantity.success) {
    fieldErrors.quantity = text(lang, "invalid_quantity");
  } else if (quantity?.success && !Number.isInteger(quantity.data) && submitted.soldByWeight !== "on") {
    fieldErrors.quantity = text(lang, "whole_quantity_only");
  }

  const groupPrices = canEditPrices
    ? parseGroupPrices(formData)
    : { prices: [], errors: {} };
  for (const [key, code] of Object.entries(groupPrices.errors)) {
    fieldErrors[key] = text(lang, code);
  }

  // The pack (a second price) is part of the prices: without the permission it is neither read nor changed.
  const packForm = canEditPrices ? parsePack(formData, submitted.soldByWeight === "on") : null;
  if (packForm) {
    Object.assign(submitted, packForm.values);
    for (const [key, code] of Object.entries(packForm.errors)) fieldErrors[key] = text(lang, code);
  }

  let imageBytes: Uint8Array | null = null;
  let imageCheck: ReturnType<typeof checkImage> | null = null;
  const file = formData.get("image");
  if (file instanceof File && file.size > 0) {
    imageBytes = new Uint8Array(await file.arrayBuffer());
    imageCheck = checkImage(imageBytes);
    if (!imageCheck.ok) fieldErrors.image = text(lang, imageCheck.error);
  }

  if (Object.keys(fieldErrors).length > 0 || !parsed.success) {
    return errorState(lang, "invalid_input", fieldErrors, submitted);
  }

  let newImagePath: string | null = null;
  if (imageBytes && imageCheck?.ok) {
    try {
      newImagePath = await uploadProductImage(imageBytes, imageCheck);
    } catch (error) {
      console.error(error);
      return errorState(lang, "image_upload_failed", {}, submitted);
    }
  }
  const removeImage = formData.get("removeImage") === "on";

  // An automatic code that was taken while the form was open (another person
  // saved first) is replaced by the next free one; a code the user typed is not.
  const keepsAutoSku =
    !id &&
    parsed.data.sku === field(formData, "generatedSku", 60).trim().toUpperCase();

  let result;
  try {
    if (id) {
      result = await updateProduct({
        id,
        input: parsed.data,
        groupPrices: groupPrices.prices,
        pack: packForm ? packForm.pack : undefined,
        canEditPrices,
        canEditCost,
        imagePath: newImagePath ?? (removeImage ? null : undefined),
      });
    } else {
      let input = parsed.data;
      for (let attempt = 0; ; attempt++) {
        result = await createProduct({
          input,
          groupPrices: groupPrices.prices,
          pack: packForm?.pack ?? null,
          openingQuantity: quantity?.success ? quantity.data : 0,
          imagePath: newImagePath,
          actorId: user.id,
        });
        const taken = !result.ok && result.error === "duplicate_sku";
        if (!taken || !keepsAutoSku || attempt >= 5) break;
        input = { ...input, sku: await suggestNextSku() };
      }
    }
  } catch (error) {
    await deleteProductImage(newImagePath);
    throw error;
  }

  if (!result.ok) {
    await deleteProductImage(newImagePath);
    const errors: Record<string, string> = {};
    if (result.error === "duplicate_sku") errors.sku = text(lang, "duplicate_sku");
    if (result.error === "duplicate_barcode") {
      errors.barcode = text(lang, "duplicate_barcode");
    }
    if (result.error === "duplicate_pack_barcode") errors.packBarcode = text(lang, "duplicate_barcode");
    if (result.error === "invalid_pack_name") errors.packNameId = text(lang, "invalid_pack_name");
    if (result.error === "invalid_pack_contents") errors.packContents = text(lang, "invalid_pack_contents");
    return errorState(lang, result.error === "duplicate_pack_barcode" ? "duplicate_barcode" : result.error, errors, submitted);
  }

  await deleteProductImage(result.replacedImagePath);

  // The cost price is kept out of the general entries (they are readable with
  // `audit.view`) and logged on its own, like price changes.
  const withoutCost = (snapshot: object | null) =>
    snapshot
      ? Object.fromEntries(
          Object.entries(snapshot).filter(([key]) => key !== "costPrice"),
        )
      : null;
  await writeAuditLog({
    actorId: user.id,
    action: id ? "product.update" : "product.create",
    entityType: "product",
    entityId: result.after.id,
    beforeData: withoutCost(result.before),
    afterData: id
      ? withoutCost(result.after)
      : { ...withoutCost(result.after), openingStock: result.openingStock },
  });

  if ((result.before?.costPrice ?? null) !== result.after.costPrice) {
    await writeAuditLog({
      actorId: user.id,
      action: "product.cost_update",
      entityType: "product",
      entityId: result.after.id,
      beforeData: { costPrice: result.before?.costPrice ?? null },
      afterData: { costPrice: result.after.costPrice },
    });
  }

  const priceView = (snapshot: typeof result.after | null) =>
    snapshot
      ? { standardPrice: snapshot.standardPrice, groupPrices: snapshot.groupPrices, pack: snapshot.pack }
      : null;
  if (
    id &&
    JSON.stringify(priceView(result.before)) !==
      JSON.stringify(priceView(result.after))
  ) {
    await writeAuditLog({
      actorId: user.id,
      action: "product.price_update",
      entityType: "product",
      entityId: result.after.id,
      beforeData: priceView(result.before),
      afterData: priceView(result.after),
    });
  }

  revalidatePath("/products");
  revalidatePath(`/products/${result.after.id}`);
  redirect(`/products?saved=${id ? "updated" : "created"}`);
}
