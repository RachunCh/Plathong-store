import type { Lang } from "@/lib/language";
import { actionLabel, changesOf, subjectOf, typedEmailOf } from "@/server/audit-view/describe";
import type { AuditRow } from "@/server/audit-view/service";

const text = {
  th: {
    details: "รายละเอียด (Details)",
    system: "ไม่ได้ลงชื่อเข้าใช้ (Not signed in)",
    ip: "IP",
    device: "อุปกรณ์ (Device)",
    none: "ไม่มีรายละเอียดเพิ่มเติม (No more details)",
    from: "ก่อน (Before)",
    to: "หลัง (After)",
  },
  ja: {
    details: "詳細 (Details)",
    system: "ログインなし (Not signed in)",
    ip: "IP",
    device: "端末 (Device)",
    none: "詳細はありません (No more details)",
    from: "変更前 (Before)",
    to: "変更後 (After)",
  },
} as const;

// Shop time, so the log reads the same wherever the server runs.
const dateFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Tokyo",
  dateStyle: "short",
  timeStyle: "medium",
});

export function AuditTableRow({
  row,
  lang,
  canViewCost,
}: {
  row: AuditRow;
  lang: Lang;
  canViewCost: boolean;
}) {
  const t = text[lang];
  const changes = changesOf(row.beforeData, row.afterData, lang, canViewCost);
  const subject = subjectOf(row.beforeData, row.afterData);
  const who = row.actorName ?? typedEmailOf(row.afterData) ?? t.system;
  const failed = row.action === "auth.login_failed" || row.action === "auth.login_denied";

  return (
    <tr className="align-top">
      <td className="whitespace-nowrap px-4 py-2 text-slate-600">{dateFormat.format(new Date(row.createdAt))}</td>
      <td className="px-3 py-2">{who}</td>
      <td className="px-3 py-2">
        <p className={`font-semibold ${failed ? "text-red-700" : ""}`}>{actionLabel(row.action, lang)}</p>
        {subject ? <p className="font-mono text-xs text-slate-500">{subject}</p> : null}
      </td>
      <td className="px-3 py-2">
        <details className="group">
          <summary className="cursor-pointer text-xs font-semibold text-accent select-none">{t.details}</summary>
          <div className="mt-2 space-y-2 rounded-xl bg-slate-50 p-3 text-xs">
            {changes.length > 0 ? (
              <table className="w-full">
                <thead className="text-slate-500">
                  <tr>
                    <th className="pr-3 text-left font-semibold" />
                    <th className="pr-3 text-left font-semibold">{t.from}</th>
                    <th className="text-left font-semibold">{t.to}</th>
                  </tr>
                </thead>
                <tbody>
                  {changes.map((change) => (
                    <tr key={change.field} className="align-top">
                      <td className="pr-3 font-semibold">{change.field}</td>
                      <td className="pr-3 break-all text-slate-500">{change.from ?? "—"}</td>
                      <td className="break-all">{change.to ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-slate-500">{t.none}</p>
            )}
            {row.ipAddress ? <p className="text-slate-500">{t.ip}: {row.ipAddress}</p> : null}
            {row.userAgent ? <p className="break-all text-slate-500">{t.device}: {row.userAgent}</p> : null}
          </div>
        </details>
      </td>
    </tr>
  );
}
