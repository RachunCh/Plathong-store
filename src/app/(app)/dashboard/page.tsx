import type { Metadata } from "next";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = {
  title: "Dashboard",
};

// The user's language (Thai or Japanese) comes first; English is always the
// second language.
const copy = {
  th: { hello: "สวัสดี" },
  ja: { hello: "ようこそ" },
} as const;

export default async function DashboardPage() {
  const user = await requireUser();
  const t = copy[user.preferredLanguage];

  return (
    <h2 className="text-2xl font-bold">
      {t.hello} (Welcome), {user.displayName}
    </h2>
  );
}
