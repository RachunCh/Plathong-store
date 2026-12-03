import type { Metadata } from "next";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = {
  title: "Dashboard",
};

// The user's language (Thai or Japanese) comes first; English is always the
// second language.
const copy = {
  th: {
    hello: "สวัสดี",
    status:
      "ระบบกำลังอยู่ระหว่างการพัฒนา โมดูลสินค้า สต็อก และการขายจะเพิ่มในภายหลัง",
  },
  ja: {
    hello: "ようこそ",
    status:
      "システムは開発中です。商品・在庫・販売モジュールは今後追加されます。",
  },
} as const;

const STATUS_EN =
  "The system is under development. Product, stock and sales modules will be added later.";

export default async function DashboardPage() {
  const user = await requireUser();
  const t = copy[user.preferredLanguage];

  return (
    <>
      <h1 className="text-2xl font-bold">
        {t.hello} (Welcome), {user.displayName}
      </h1>
      <p className="mt-1 text-slate-600">{t.status}</p>
      <p className="text-sm text-slate-500">{STATUS_EN}</p>
    </>
  );
}
