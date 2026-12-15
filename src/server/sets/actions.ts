"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { guard } from "@/server/action-helpers";
import { writeAuditLog } from "@/server/audit";
import { type MessageCode, MESSAGES, text } from "@/server/messages";
import { setSchema } from "./schema";
import { saveSet } from "./service";

export type SaveSetResponse = { status: "error"; message: string; productId?: string; field?: "names" };

// Creates a set, or changes one when the request carries its id. On success it goes back to the list.
export async function saveProductSet(request: unknown): Promise<SaveSetResponse> {
  const { user, denied } = await guard("product.manage");
  if (denied) return { status: "error", message: denied.message };
  const lang = user.preferredLanguage;

  const parsed = setSchema.safeParse(request);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const code = issue.message in MESSAGES ? (issue.message as MessageCode) : "invalid_input";
    const productId = issue.path[0] === "items" && typeof issue.path[1] === "number" ? (request as { items?: { productId?: string }[] }).items?.[issue.path[1]]?.productId : undefined;
    return { status: "error", message: text(lang, code), productId };
  }

  const id = parsed.data.id ?? null;
  const result = await saveSet(id, parsed.data);
  if (!result.ok) {
    return {
      status: "error",
      message: text(lang, result.error),
      productId: result.error === "set_product_invalid" ? result.productId : undefined,
      field: result.error === "duplicate_name" ? "names" : undefined,
    };
  }

  await writeAuditLog({
    actorId: user.id,
    action: id ? "product_set.update" : "product_set.create",
    entityType: "product_set",
    entityId: result.after.id,
    beforeData: result.before,
    afterData: result.after,
  });

  revalidatePath("/sets");
  revalidatePath(`/sets/${result.after.id}`);
  redirect(`/sets?saved=${id ? "updated" : "created"}`);
}
