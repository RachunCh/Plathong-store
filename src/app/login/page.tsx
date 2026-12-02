import type { Metadata } from "next";
import { LoginScreen } from "./login-screen";

export const metadata: Metadata = {
  title: "เข้าสู่ระบบ / ログイン",
};

export default function LoginPage() {
  return (
    <main className="bg-seigaiha flex min-h-screen items-center justify-center px-4 py-8">
      <LoginScreen />
    </main>
  );
}
