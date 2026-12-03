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
