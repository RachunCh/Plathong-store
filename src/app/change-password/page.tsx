import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getCurrentUser } from "@/server/auth/session";
import { ChangePasswordScreen } from "./change-password-screen";

export const metadata: Metadata = { title: "Change password" };

// Signed-in users only.
async function Gate() {
  const user = await getCurrentUser();
  if (!user) redirect("/session-ended");
  return <ChangePasswordScreen />;
}

export default function ChangePasswordPage() {
  return (
    <Suspense>
      <Gate />
    </Suspense>
  );
}
