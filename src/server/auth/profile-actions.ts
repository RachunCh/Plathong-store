"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { userProfiles } from "@/db/schema";
import { requireUser } from "./session";

// Saves the signed-in user's own language (Thai or Japanese). English is always
// shown as the second language. It only ever changes the caller's own profile.
export async function setPreferredLanguage(lang: string): Promise<void> {
  const user = await requireUser();
  if (lang !== "th" && lang !== "ja") return;
  if (user.preferredLanguage === lang) return;

  await db
    .update(userProfiles)
    .set({ preferredLanguage: lang })
    .where(eq(userProfiles.id, user.id));

  revalidatePath("/", "layout");
}
