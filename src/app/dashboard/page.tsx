import type { Metadata } from "next";
import { Suspense } from "react";
import { logout } from "@/server/auth/actions";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = {
  title: "แดชบอร์ด / ダッシュボード",
};

// Reads the session, so it must render at request time inside Suspense.
async function Welcome() {
  const user = await requireUser();
  const isThai = user.preferredLanguage === "th";

  return (
    <>
      <h1 className="mt-4 text-2xl font-bold tracking-tight">
        {isThai ? "สวัสดี" : "ようこそ"}, {user.displayName}
      </h1>
      <p className="mt-1 text-slate-600">
        {isThai ? user.role.nameTh : user.role.nameJa}
      </p>
      <form action={logout} className="mt-8">
        <button
          type="submit"
          className="rounded-lg border border-slate-300 px-4 py-2 font-medium hover:bg-slate-100"
        >
          ออกจากระบบ / ログアウト
        </button>
      </form>
    </>
  );
}

export default function DashboardPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6 py-16 text-slate-900">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-sm font-semibold tracking-wide text-teal-700">
          PLATHONG ASIAN FOOD
        </p>
        <Suspense fallback={<p className="mt-4 text-slate-500">…</p>}>
          <Welcome />
        </Suspense>
      </section>
    </main>
  );
}
