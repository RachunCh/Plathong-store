import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginScreen } from "./login-screen";

export const metadata: Metadata = {
  title: "Log in",
};

export default function LoginPage() {
  return (
    <main className="bg-seigaiha flex min-h-screen items-center justify-center px-4 py-8">
      <Suspense>
        <LoginScreen />
      </Suspense>
    </main>
  );
}
