import type { Lang } from "@/lib/language";

export function PageHeader({
  title,
  titleEn,
  description,
}: {
  title: string;
  titleEn: string;
  description?: string;
}) {
  return (
    <div className="mb-6">
      <h1 className="text-2xl font-bold">
        {title} <span className="text-lg font-semibold text-slate-500">({titleEn})</span>
      </h1>
      {description ? (
        <p className="mt-1 max-w-3xl text-sm text-slate-600">{description}</p>
      ) : null}
    </div>
  );
}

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
