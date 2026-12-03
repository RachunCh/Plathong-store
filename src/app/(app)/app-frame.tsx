import { Brand } from "@/components/brand";
import { NavLinks } from "@/components/nav-links";
import { logout } from "@/server/auth/actions";
import { requireUser } from "@/server/auth/session";
import { getNavItems } from "./nav";

const copy = {
  th: {
    subtitle: "ระบบจัดการร้านค้า & POS (Retail & POS)",
    logout: "ออกจากระบบ / Log out",
  },
  ja: {
    subtitle: "店舗管理・POSシステム (Retail & POS)",
    logout: "ログアウト / Log out",
  },
} as const;

const capitalize = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1);

// Header + menu around every signed-in page. This is not an access check:
// each page still verifies the user and permission itself.
export async function AppFrame({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const t = copy[user.preferredLanguage];
  const roleName =
    user.preferredLanguage === "th" ? user.role.nameTh : user.role.nameJa;

  return (
    <div className="flex min-h-screen flex-col bg-surface">
      <header className="bg-ink text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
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

      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col md:flex-row">
        <aside className="border-b border-slate-200 bg-white p-2 md:w-64 md:shrink-0 md:border-b-0 md:border-r md:p-4">
          <NavLinks items={getNavItems(user)} />
        </aside>
        <main className="min-w-0 flex-1 p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}
