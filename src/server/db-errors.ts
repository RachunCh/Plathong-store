// Drizzle wraps database errors, so look through the `cause` chain.
function hasDatabaseCode(error: unknown, code: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth++) {
    if ((current as { code?: string }).code === code) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

export const isUniqueViolation = (error: unknown) =>
  hasDatabaseCode(error, "23505");

export const isForeignKeyViolation = (error: unknown) =>
  hasDatabaseCode(error, "23503");

// Name of the constraint or index that a unique violation hit, if any.
export function uniqueViolationName(error: unknown): string | null {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth++) {
    const candidate = current as { code?: string; constraint_name?: string };
    if (candidate.code === "23505") return candidate.constraint_name ?? "";
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}
