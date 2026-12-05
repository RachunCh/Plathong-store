import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSessionUser } from "@/server/auth/session";
import { ChangePasswordScreen } from "./change-password-screen";

export const metadata: Metadata = { title: "Change password" };

// Signed-in users only. A user with a system-generated initial password is sent
// here by every other page until they choose their own password.
async function Gate() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return <ChangePasswordScreen forced={user.mustChangePassword} />;
}

export default function ChangePasswordPage() {
  return (
    <Suspense>
      <Gate />
    </Suspense>
  );
}
