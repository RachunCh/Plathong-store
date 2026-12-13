// Why items are given away free (¥0). No server-only code, so the register can use it too.
export const FREE_REASONS = ["gift", "manufacturer", "other"] as const;
export type FreeReasonCode = (typeof FREE_REASONS)[number];
export type FreeReason = { reason: FreeReasonCode; note: string };
