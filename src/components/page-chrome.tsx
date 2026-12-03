import type { Lang } from "@/lib/language";

const noAccess = {
  th: "คุณไม่มีสิทธิ์เข้าถึงหน้านี้",
  ja: "このページを表示する権限がありません",
} as const;

export function NoAccess({ lang }: { lang: Lang }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6">
      <p className="font-semibold">{noAccess[lang]}</p>
      <p className="text-sm text-slate-500">
        You don&apos;t have access to this page. Ask an Owner or Admin for permission.
      </p>
    </div>
  );
}
