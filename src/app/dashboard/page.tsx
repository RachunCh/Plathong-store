import type { Metadata } from "next";
import { Suspense } from "react";
import { logout } from "@/server/auth/actions";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = {
  title: "แดชบอร์ด / ダッシュボード",
};

const SHELL_BRAND = (
  <div className="flex items-center gap-3">
    <div
      aria-hidden="true"
      className="flex size-10 items-center justify-center rounded-xl border border-slate-600 bg-ink-soft text-lg font-bold text-indigo-300"
    >
      魚
    </div>
    <div>
      <p className="font-bold leading-tight">Plathong Asian Food</p>
      <p className="text-xs text-slate-400">ระบบจัดการร้านค้า & POS</p>
    </div>
  </div>
);

// Reads the session, so it must render at request time inside Suspense.
async function Session() {
  const user = await requireUser();
  const isThai = user.preferredLanguage === "th";

  return (
    <>
      <header className="bg-ink text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          {SHELL_BRAND}
          <div className="flex items-center gap-3">
            <p className="inline-flex items-center gap-2 rounded-full border border-slate-600 bg-ink-soft px-3 py-1.5 text-xs">
              <span className="size-2 rounded-full bg-success" />
              <span className="font-semibold">{user.displayName}</span>
              <span className="text-slate-400">
                {isThai ? user.role.nameTh : user.role.nameJa}
              </span>
            </p>
            <form action={logout}>
              <button
                type="submit"
                className="rounded-lg border border-slate-600 px-3 py-1.5 text-sm font-medium text-slate-200 transition hover:bg-ink-soft"
              >
                ออกจากระบบ / ログアウト
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8">
        <h1 className="text-2xl font-bold">
          {isThai ? "สวัสดี" : "ようこそ"}, {user.displayName}
        </h1>
        <p className="mt-1 text-slate-600">
          {isThai
            ? "ระบบกำลังอยู่ระหว่างการพัฒนา โมดูลสินค้า สต็อก และการขายจะเพิ่มในภายหลัง"
            : "システムは開発中です。商品・在庫・販売モジュールは今後追加されます。"}
        </p>
      </main>
    </>
  );
}

function SessionFallback() {
  return (
    <>
      <header className="bg-ink px-4 py-3 text-white">
        <div className="mx-auto max-w-5xl">{SHELL_BRAND}</div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8 text-slate-400">…</main>
    </>
  );
}

export default function DashboardPage() {
  return (
    <div className="min-h-screen bg-surface">
      <Suspense fallback={<SessionFallback />}>
        <Session />
      </Suspense>
    </div>
  );
}
