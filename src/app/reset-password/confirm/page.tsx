import type { Metadata } from "next";
import { Suspense } from "react";
import { ConfirmScreen } from "./confirm-screen";

export const metadata: Metadata = { title: "Reset password" };

type Params = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value) ?? "";

// The emailed link lands here. Nothing happens until the user presses the
// button, so mail scanners that open links can't use up the one-time token.
async function Confirm({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  return (
    <ConfirmScreen
      tokenHash={one(params.token_hash).slice(0, 600)}
      type={one(params.type).slice(0, 30)}
      code={one(params.code).slice(0, 600)}
    />
  );
}

export default function ConfirmPage({ searchParams }: { searchParams: Promise<Params> }) {
  return (
    <Suspense>
      <Confirm searchParams={searchParams} />
    </Suspense>
  );
}
