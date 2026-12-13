import "server-only";

import { asc, count, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { packNames, productPacks } from "@/db/schema";
import { uniqueViolationName } from "@/server/db-errors";
import type { PackNameInput } from "./schema";

// Only the fields the screen shows.
export type PackNameRow = {
  id: string;
  nameTh: string;
  nameJa: string;
  sortOrder: number;
  isActive: boolean;
  productCount: number;
};

export type PackNameSnapshot = Omit<PackNameRow, "productCount">;

export type SavePackNameResult =
  | { ok: true; before: PackNameSnapshot | null; after: PackNameSnapshot }
  | { ok: false; error: "duplicate_name" | "not_found" };

const snapshotColumns = {
  id: packNames.id,
  nameTh: packNames.nameTh,
  nameJa: packNames.nameJa,
  sortOrder: packNames.sortOrder,
  isActive: packNames.isActive,
};

// Every pack name, in the order set by dragging on the Pack Names screen.
export async function listPackNames(): Promise<PackNameRow[]> {
  return db
    .select({ ...snapshotColumns, productCount: count(productPacks.id) })
    .from(packNames)
    .leftJoin(productPacks, eq(productPacks.packNameId, packNames.id))
    .groupBy(packNames.id)
    .orderBy(asc(packNames.sortOrder), asc(packNames.nameTh), asc(packNames.id));
}

export async function getPackName(
  id: string,
): Promise<(PackNameRow & { updatedAt: string }) | null> {
  const [row] = await db
    .select({
      ...snapshotColumns,
      productCount: sql<number>`(select count(*)::int from product_packs p where p.pack_name_id = pack_names.id)`,
      updatedAt: packNames.updatedAt,
    })
    .from(packNames)
    .where(eq(packNames.id, id));
  return row ? { ...row, updatedAt: row.updatedAt.toISOString() } : null;
}

export async function createPackName(
  input: PackNameInput,
): Promise<SavePackNameResult> {
  try {
    const [after] = await db
      .insert(packNames)
      // A new pack name goes to the end of the list.
      .values({
        ...input,
        sortOrder: sql`(select coalesce(max(sort_order), 0) + 1 from pack_names)`,
      })
      .returning(snapshotColumns);
    return { ok: true, before: null, after };
  } catch (error) {
    if (uniqueViolationName(error) !== null) {
      return { ok: false, error: "duplicate_name" };
    }
    throw error;
  }
}

export async function updatePackName(
  id: string,
  input: PackNameInput,
): Promise<SavePackNameResult> {
  try {
    return await db.transaction(async (tx): Promise<SavePackNameResult> => {
      const [before] = await tx
        .select(snapshotColumns)
        .from(packNames)
        .where(eq(packNames.id, id))
        .for("update");
      if (!before) return { ok: false, error: "not_found" };

      const [after] = await tx
        .update(packNames)
        .set(input)
        .where(eq(packNames.id, id))
        .returning(snapshotColumns);
      return { ok: true, before, after };
    });
  } catch (error) {
    if (uniqueViolationName(error) !== null) {
      return { ok: false, error: "duplicate_name" };
    }
    throw error;
  }
}

export type ReorderResult =
  | { ok: true; before: string[]; after: string[] }
  | { ok: false; error: "not_found" };

// Saves the order of the list as dragged: the given pack names first, in that order,
// then any that were added meanwhile, in their current order. Everything is renumbered
// 1, 2, 3, ... so equal numbers can never leave the order undecided.
export async function reorderPackNames(orderedIds: string[]): Promise<ReorderResult> {
  return db.transaction(async (tx): Promise<ReorderResult> => {
    const current = await tx
      .select({ id: packNames.id, sortOrder: packNames.sortOrder })
      .from(packNames)
      .orderBy(asc(packNames.sortOrder), asc(packNames.nameTh), asc(packNames.id))
      .for("update");

    const known = new Set(current.map((row) => row.id));
    if (orderedIds.some((id) => !known.has(id))) return { ok: false, error: "not_found" };

    const given = new Set(orderedIds);
    const finalOrder = [...orderedIds, ...current.map((row) => row.id).filter((id) => !given.has(id))];
    const before = new Map(current.map((row) => [row.id, row.sortOrder]));

    for (const [index, id] of finalOrder.entries()) {
      if (before.get(id) !== index + 1) {
        await tx.update(packNames).set({ sortOrder: index + 1 }).where(eq(packNames.id, id));
      }
    }
    return { ok: true, before: current.map((row) => row.id), after: finalOrder };
  });
}
