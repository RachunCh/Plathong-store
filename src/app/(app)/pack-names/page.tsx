import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess } from "@/components/page-chrome";
import { buttonClasses } from "@/components/pill-button";
import { renderKey } from "@/lib/render-key";
import { hasPermission, requireUser } from "@/server/auth/session";
import { listPackNames } from "@/server/pack-names/service";
import { SortablePackNames } from "./sortable-pack-names";

export const metadata: Metadata = { title: "Pack Names" };

const text = {
  th: {
    add: "+ เพิ่มหน่วยสินค้า (Add pack name)",
    empty: "ยังไม่มีหน่วยสินค้า (No pack names yet)",
    created: "เพิ่มหน่วยสินค้าแล้ว (Pack name added)",
    updated: "บันทึกหน่วยสินค้าแล้ว (Pack name saved)",
  },
  ja: {
    add: "+ パック名を追加 (Add pack name)",
    empty: "パック名はまだありません (No pack names yet)",
    created: "パック名を追加しました (Pack name added)",
    updated: "パック名を保存しました (Pack name saved)",
  },
} as const;

type Params = Record<string, string | string[] | undefined>;

export default async function PackNamesPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const user = await requireUser();
  const lang = user.preferredLanguage;
  if (!hasPermission(user, "product.manage")) return <NoAccess lang={lang} />;

  const t = text[lang];
  const items = await listPackNames();
  const savedParam = (await searchParams).saved;
  const saved = Array.isArray(savedParam) ? savedParam[0] : savedParam;

  return (
    <div className="space-y-5">
      {saved === "created" || saved === "updated" ? (
        <p role="status" className="rounded-xl bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800">
          {saved === "created" ? t.created : t.updated}
        </p>
      ) : null}

      <div className="flex justify-end">
        <Link href="/pack-names/new" className={buttonClasses("success")}>{t.add}</Link>
      </div>

      {items.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">{t.empty}</p>
      ) : (
        <SortablePackNames
          key={renderKey()}
          lang={lang}
          initial={items.map((packName) => ({
            id: packName.id,
            nameTh: packName.nameTh,
            nameJa: packName.nameJa,
            isActive: packName.isActive,
            productCount: packName.productCount,
          }))}
        />
      )}
    </div>
  );
}
