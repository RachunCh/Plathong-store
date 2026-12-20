"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { InfoTip } from "@/components/info-tip";
import { buttonClasses } from "@/components/pill-button";
import type { Lang } from "@/lib/language";
import { type PriceResponse, applyPriceUpdate, previewPriceUpdate } from "@/server/price-update/actions";

const text = {
  th: {
    back: "← กลับไปรายการสินค้า (Back to products)",
    exportXlsx: "ส่งออกราคา Excel (Export .xlsx)",
    exportCsv: "CSV (.csv)",
    exportInfo: "ส่งออกสินค้าที่เปิดขายทั้งหมดพร้อมราคา (ไม่มีสต็อก) แก้ราคาหรืออัตราภาษีใน Excel แล้วอัปโหลดกลับด้านล่าง เซลล์ว่าง = ไม่เปลี่ยน (Exports all active products with their prices, without stock. Edit the prices or tax rate in Excel and upload it below. An empty cell means no change)",
    file: "ไฟล์ Excel หรือ CSV ที่แก้แล้ว (Edited file)",
    fileInfo: "ใช้ไฟล์ที่ส่งออกจากหน้านี้ ระบบจะแสดงตัวอย่างก่อน ไม่บันทึกอะไรจนกว่าจะยืนยัน และถ้ามีแถวผิดแม้แถวเดียวจะไม่บันทึกเลย (Use the file exported from this page. You see a preview first; nothing is saved until you confirm, and if even one row is wrong nothing is saved)",
    check: "ตรวจสอบไฟล์ (Check file)",
    checking: "กำลังตรวจสอบ… (Checking…)",
    confirm: "ยืนยันอัปเดตราคา (Confirm update)",
    updating: "กำลังอัปเดต… (Updating…)",
    summary: (c: { total: number; ok: number; unchanged: number; errors: number }) =>
      `ทั้งหมด ${c.total} แถว · เปลี่ยน ${c.ok} · ไม่เปลี่ยน ${c.unchanged} · ผิด ${c.errors} (${c.total} rows · ${c.ok} will change · ${c.unchanged} unchanged · ${c.errors} with problems)`,
    onlyProblems: "แสดงเฉพาะแถวที่ผิด (Show only problems)",
    fixFile: "แก้ไฟล์แล้วเลือกไฟล์ใหม่อีกครั้ง (Fix the file and choose it again)",
    line: "แถว (Row)",
    sku: "SKU",
    name: "ชื่อสินค้า (Name)",
    changes: "ที่เปลี่ยน (Changes)",
    result: "ผลตรวจ (Result)",
    ok: "ตกลง (OK)",
    none: "ไม่เปลี่ยน (No change)",
    done: (applied: number, unchanged: number) => `อัปเดต ${applied} สินค้า ข้าม ${unchanged} แถว (Updated ${applied} products, skipped ${unchanged})`,
  },
  ja: {
    back: "← 商品一覧へ (Back to products)",
    exportXlsx: "価格をExcelで書き出し (Export .xlsx)",
    exportCsv: "CSV (.csv)",
    exportInfo: "販売中の全商品を価格つきで書き出します（在庫は含みません）。Excelで価格や税率を編集し、下でアップロードしてください。空欄は変更なしです (Exports all active products with their prices, without stock. Edit the prices or tax rate in Excel and upload it below. An empty cell means no change)",
    file: "編集したExcelまたはCSVファイル (Edited file)",
    fileInfo: "この画面で書き出したファイルを使ってください。先にプレビューを表示し、確定するまで何も保存されません。1行でも誤りがあると何も保存しません (Use the file exported from this page. You see a preview first; nothing is saved until you confirm, and if even one row is wrong nothing is saved)",
    check: "ファイルを確認 (Check file)",
    checking: "確認中… (Checking…)",
    confirm: "価格の更新を確定 (Confirm update)",
    updating: "更新中… (Updating…)",
    summary: (c: { total: number; ok: number; unchanged: number; errors: number }) =>
      `全${c.total}行 · 変更 ${c.ok} · 変更なし ${c.unchanged} · エラー ${c.errors} (${c.total} rows · ${c.ok} will change · ${c.unchanged} unchanged · ${c.errors} with problems)`,
    onlyProblems: "エラー行のみ表示 (Show only problems)",
    fixFile: "ファイルを修正して、もう一度選択してください (Fix the file and choose it again)",
    line: "行 (Row)",
    sku: "SKU",
    name: "商品名 (Name)",
    changes: "変更内容 (Changes)",
    result: "結果 (Result)",
    ok: "OK (OK)",
    none: "変更なし (No change)",
    done: (applied: number, unchanged: number) => `${applied}商品を更新し、${unchanged}行をスキップしました (Updated ${applied} products, skipped ${unchanged})`,
  },
} as const;

export function PricesForm({ lang }: { lang: Lang }) {
  const t = text[lang];
  const [file, setFile] = useState<File | null>(null);
  const [response, setResponse] = useState<PriceResponse | null>(null);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [pending, startTransition] = useTransition();
  const [step, setStep] = useState<"check" | "update">("check");
  const input = useRef<HTMLInputElement>(null);

  function run(action: typeof previewPriceUpdate, which: "check" | "update") {
    if (!file) return;
    const data = new FormData();
    data.set("file", file);
    setStep(which);
    startTransition(async () => {
      try {
        setResponse(await action(data));
      } catch {
        setResponse({ status: "error", message: "ERROR" });
      }
    });
  }

  const preview = response?.status === "preview" ? response : null;
  const canConfirm = preview !== null && preview.counts.errors === 0 && preview.counts.ok > 0;
  const rows = preview ? (onlyProblems ? preview.rows.filter((row) => row.status === "error") : preview.rows) : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/products" className={buttonClasses("neutral")}>{t.back}</Link>
        <a href="/api/products/prices/export" className={buttonClasses("neutral")}>{t.exportXlsx}</a>
        <a href="/api/products/prices/export?format=csv" className={buttonClasses("neutral")}>{t.exportCsv}</a>
        <InfoTip text={t.exportInfo} />
      </div>

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2">
          <label htmlFor="price-file" className="text-sm font-semibold">{t.file}</label>
          <InfoTip text={t.fileInfo} />
        </div>
        <input
          ref={input}
          id="price-file"
          type="file"
          accept=".xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setResponse(null);
          }}
          className="block w-full max-w-xl text-sm file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-sm file:font-semibold hover:file:bg-slate-200"
        />
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!file || pending}
            onClick={() => run(previewPriceUpdate, "check")}
            className={`${buttonClasses("search")} disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {pending && step === "check" ? t.checking : t.check}
          </button>
          {canConfirm ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => run(applyPriceUpdate, "update")}
              className={`${buttonClasses("primary")} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {pending && step === "update" ? t.updating : t.confirm}
            </button>
          ) : null}
        </div>
      </section>

      {response?.status === "error" ? (
        <p role="status" className="rounded-xl bg-red-50 px-4 py-2 text-sm font-semibold text-red-700">{response.message}</p>
      ) : null}

      {response?.status === "applied" ? (
        <p role="status" className="rounded-xl bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800">
          {response.message} — {t.done(response.applied, response.unchanged)}
        </p>
      ) : null}

      {preview ? (
        <section className="space-y-3">
          {preview.message ? (
            <p role="status" className="rounded-xl bg-red-50 px-4 py-2 text-sm font-semibold text-red-700">{preview.message}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-4">
            <p role="status" className={`text-sm font-semibold ${preview.counts.errors > 0 ? "text-red-700" : "text-slate-700"}`}>
              {t.summary(preview.counts)}
            </p>
            {preview.counts.errors > 0 ? (
              <>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" checked={onlyProblems} onChange={(event) => setOnlyProblems(event.target.checked)} />
                  {t.onlyProblems}
                </label>
                <span className="text-sm text-slate-500">{t.fixFile}</span>
              </>
            ) : null}
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full min-w-[48rem] text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">{t.line}</th>
                  <th className="px-3 py-3">{t.sku}</th>
                  <th className="px-3 py-3">{t.name}</th>
                  <th className="px-3 py-3">{t.changes}</th>
                  <th className="px-3 py-3">{t.result}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <tr key={row.line} data-status={row.status} className={row.status === "error" ? "bg-red-50" : row.status === "unchanged" ? "text-slate-400" : ""}>
                    <td className="px-4 py-2">{row.line}</td>
                    <td className="px-3 py-2 font-mono text-xs">{row.sku}</td>
                    <td className="px-3 py-2">{row.name ?? "—"}</td>
                    <td className="px-3 py-2">
                      {row.changes.length === 0 ? "—" : (
                        <ul className="space-y-0.5">
                          {row.changes.map((change) => (
                            <li key={change.label} className="whitespace-nowrap">
                              <span className="text-slate-500">{change.label}: </span>
                              {change.before ?? "—"} → <span className="font-semibold">{change.after}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {row.status === "ok" ? (
                        <span className="font-semibold text-emerald-700">{t.ok}</span>
                      ) : (
                        <span className={row.status === "error" ? "font-semibold text-red-700" : ""}>{row.message ?? t.none}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
