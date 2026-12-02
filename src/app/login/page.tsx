import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "เข้าสู่ระบบ / ログイン",
};

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6 py-16 text-slate-900">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-sm font-semibold tracking-wide text-teal-700">
          PLATHONG ASIAN FOOD
        </p>
        <h1 className="mt-4 text-2xl font-bold tracking-tight">
          เข้าสู่ระบบพนักงาน
        </h1>
        <p className="text-slate-600">スタッフログイン</p>
        <LoginForm />
      </section>
    </main>
  );
}
