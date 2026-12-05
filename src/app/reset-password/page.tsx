import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { hasRecoveryCookie } from "@/server/auth/recovery";
import { getCurrentUser } from "@/server/auth/session";
import { ResetScreen } from "./reset-screen";

export const metadata: Metadata = { title: "New password" };

// Only reachable through a confirmed reset link (session + short-lived cookie).
async function Gate() {
  const [user, recovering] = await Promise.all([getCurrentUser(), hasRecoveryCookie()]);
  if (!user || !recovering) redirect("/forgot-password");
  return <ResetScreen />;
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <Gate />
    </Suspense>
  );
}
