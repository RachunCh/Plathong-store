import Link from "next/link";
import { PillContent, pillClasses } from "@/components/pill-button";
import { logout } from "@/server/auth/actions";
import { hasPermission, requireUser } from "@/server/auth/session";
import { getRefillSummary } from "@/server/stock/alerts";
import { AppShell } from "./app-shell";
import { getNavGroups, getNavItems } from "./nav";

const copy = {
  th: {
    menu: "เมนูหลัก (Main menu)",
    logout: "ออกจากระบบ / Log out",
    password: "เปลี่ยนรหัสผ่าน (Change password)",
  },
  ja: {
    menu: "メインメニュー (Main menu)",
    logout: "ログアウト / Log out",
    password: "パスワード変更 (Change password)",
  },
} as const;

const capitalize = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1);

// Sidebar + top bar around every signed-in page. This is not an access check:
// each page still verifies the user and permission itself.
export async function AppFrame({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const t = copy[user.preferredLanguage];
  // Products that need refilling, shown as a badge on the Products menu entry.
  const refill = hasPermission(user, "inventory.adjust")
    ? await getRefillSummary()
    : null;
  const badges: Record<string, number> = refill
    ? { "/products": refill.out + refill.low }
    : {};
  const roleName =
    user.preferredLanguage === "th" ? user.role.nameTh : user.role.nameJa;

  return (
    <AppShell
      items={getNavItems(user, badges)}
      groups={getNavGroups(user)}
      lang={user.preferredLanguage}
      displayName={user.displayName}
      roleLabel={`${roleName} (${capitalize(user.role.code)})`}
      menuLabel={t.menu}
      sidebarFooter={
        <>
          <Link
            href="/change-password"
            className="block text-xs font-semibold text-slate-300 underline-offset-2 hover:underline"
          >
            {t.password}
          </Link>
          <form action={logout}>
            <button type="submit" className={pillClasses("dark", { full: true })}>
              <PillContent icon="logout" variant="dark" full>
                {t.logout}
              </PillContent>
            </button>
          </form>
          <p className="text-[11px] leading-relaxed text-slate-400">
            © {new Date().getFullYear()} Plathong Asian Food
            <br />
            Developed by{" "}
            <a
              href="mailto:rachun.chom@gmail.com"
              className="text-slate-300 underline-offset-2 hover:underline"
            >
              rachun.chom@gmail.com
            </a>
          </p>
        </>
      }
    >
      {children}
    </AppShell>
  );
}
