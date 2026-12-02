import type { Metadata } from "next";
import { Suspense } from "react";
import { Brand } from "@/components/brand";
import { logout } from "@/server/auth/actions";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = {
  title: "Dashboard",
};

// The signed-in user's language (Thai or Japanese) comes first; English is
// always the second language.
const copy = {
  th: {
    subtitle: "ระบบจัดการร้านค้า & POS (Retail & POS)",
    hello: "สวัสดี",
    logout: "ออกจากระบบ / Log out",
    status: "ระบบกำลังอยู่ระหว่างการพัฒนา โมดูลสินค้า สต็อก และการขายจะเพิ่มในภายหลัง",
    statusEn:
      "The system is under development. Product, stock and sales modules will be added later.",
  },
  ja: {
    subtitle: "店舗管理・POSシステム (Retail & POS)",
    hello: "ようこそ",
    logout: "ログアウト / Log out",
    status: "システムは開発中です。商品・在庫・販売モジュールは今後追加されます。",
    statusEn:
      "The system is under development. Product, stock and sales modules will be added later.",
  },
} as const;

const capitalize = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1);

// Reads the session, so it must render at request time inside Suspense.
async function Session() {
  const user = await requireUser();
  const t = copy[user.preferredLanguage];
  const roleName =
    user.preferredLanguage === "th" ? user.role.nameTh : user.role.nameJa;

  return (
    <>
      <header className="bg-ink text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Brand variant="dark" subtitle={t.subtitle} />
          <div className="flex items-center gap-3">
            <p className="inline-flex items-center gap-2 rounded-full border border-slate-600 bg-ink-soft px-3 py-1.5 text-xs">
              <span className="size-2 rounded-full bg-success" />
              <span className="font-semibold">{user.displayName}</span>
              <span className="text-slate-400">
                {roleName} ({capitalize(user.role.code)})
              </span>
            </p>
            <form action={logout}>
              <button
                type="submit"
                className="rounded-lg border border-slate-600 px-3 py-1.5 text-sm font-medium text-slate-200 transition hover:bg-ink-soft"
              >
                {t.logout}
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8">
        <h1 className="text-2xl font-bold">
          {t.hello} (Welcome), {user.displayName}
        </h1>
        <p className="mt-1 text-slate-600">{t.status}</p>
        <p className="text-sm text-slate-500">{t.statusEn}</p>
      </main>
    </>
  );
}

function SessionFallback() {
  return (
    <>
      <header className="bg-ink px-4 py-3 text-white">
        <div className="mx-auto max-w-5xl">
          <Brand variant="dark" subtitle="Retail & POS" />
        </div>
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
