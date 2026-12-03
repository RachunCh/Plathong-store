import { logout } from "@/server/auth/actions";
import { requireUser } from "@/server/auth/session";
import { AppShell } from "./app-shell";
import { getNavItems } from "./nav";

const copy = {
  th: {
    menu: "เมนูหลัก (Main menu)",
    logout: "ออกจากระบบ / Log out",
  },
  ja: {
    menu: "メインメニュー (Main menu)",
    logout: "ログアウト / Log out",
  },
} as const;

const capitalize = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1);

// Sidebar + top bar around every signed-in page. This is not an access check:
// each page still verifies the user and permission itself.
export async function AppFrame({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const t = copy[user.preferredLanguage];
  const roleName =
    user.preferredLanguage === "th" ? user.role.nameTh : user.role.nameJa;

  return (
    <AppShell
      items={getNavItems(user)}
      lang={user.preferredLanguage}
      displayName={user.displayName}
      roleLabel={`${roleName} (${capitalize(user.role.code)})`}
      menuLabel={t.menu}
      sidebarFooter={
        <>
          <form action={logout}>
            <button
              type="submit"
              className="w-full rounded-xl border border-slate-700 px-3 py-2 text-sm font-medium text-slate-200 transition hover:bg-white/10"
            >
              {t.logout}
            </button>
          </form>
          <p className="flex items-center gap-2 font-mono text-[11px] text-emerald-400">
            <span className="size-1.5 rounded-full bg-emerald-400" />
            Zero Client-Side Logic · RBAC
          </p>
        </>
      }
    >
      {children}
    </AppShell>
  );
}
