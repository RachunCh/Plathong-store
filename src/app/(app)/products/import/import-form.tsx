"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { InfoTip } from "@/components/info-tip";
import { buttonClasses } from "@/components/pill-button";
import type { Lang } from "@/lib/language";
import {
  type ImportResponse,
  applyStockImport,
  previewStockImport,
} from "@/server/stock-import/actions";

const text = {
  th: {
    file: "ไฟล์ Excel หรือ CSV (File)",
    check: "ตรวจสอบไฟล์ (Check file)",
    checking: "กำลังตรวจสอบ… (Checking…)",
    confirm: "ยืนยันนำเข้า (Confirm import)",
    importing: "กำลังนำเข้า… (Importing…)",
    back: "← กลับไปรายการสินค้า (Back to products)",
    templateXlsx: "ดาวน์โหลดไฟล์ตัวอย่าง Excel (Template .xlsx)",
    templateCsv: "CSV (.csv)",
    info: "ไฟล์ต้องมีคอลัมน์ SKU (หรือ Barcode), Type และ Quantity และ Note ประเภท in = รับเข้า (บวกจำนวน) ประเภท count = นับสต็อก (ตั้งเป็นจำนวนที่นับ ต้องมีหมายเหตุ) ระบบจะแสดงตัวอย่างก่อน ไม่บันทึกอะไรจนกว่าจะยืนยัน และถ้ามีแถวผิดแม้แถวเดียวจะไม่นำเข้าเลย (The file needs SKU (or Barcode), Type and Quantity columns, plus Note. Type in adds to the stock; type count sets the stock to the counted number and needs a note. You see a preview first; nothing is saved until you confirm, and if even one row is wrong nothing is imported)",
    summary: (c: { total: number; ok: number; unchanged: number; errors: number }) =>
      `ทั้งหมด ${c.total} แถว · เปลี่ยนสต็อก ${c.ok} · ไม่เปลี่ยน ${c.unchanged} · ผิด ${c.errors} (${c.total} rows · ${c.ok} will change · ${c.unchanged} unchanged · ${c.errors} with problems)`,
    onlyProblems: "แสดงเฉพาะแถวที่ผิด (Show only problems)",
    line: "แถว (Row)",
    sku: "SKU",
    name: "ชื่อสินค้า (Name)",
    type: "ประเภท (Type)",
    stockIn: "รับเข้า (Stock in)",
    count: "นับสต็อก (Count)",
    quantity: "จำนวน (Qty)",
    change: "สต็อก (Stock)",
    note: "หมายเหตุ (Note)",
    result: "ผลตรวจ (Result)",
    ok: "ตกลง (OK)",
    unchanged: "ไม่เปลี่ยน (No change)",
    done: (applied: number, unchanged: number) =>
      `นำเข้าแล้ว ${applied} แถว ข้าม ${unchanged} แถว (Imported ${applied} rows, skipped ${unchanged})`,
    fixFile: "แก้ไฟล์แล้วเลือกไฟล์ใหม่อีกครั้ง (Fix the file and choose it again)",
  },
  ja: {
    file: "ExcelまたはCSVファイル (File)",
    check: "ファイルを確認 (Check file)",
    checking: "確認中… (Checking…)",
    confirm: "取り込みを確定 (Confirm import)",
    importing: "取り込み中… (Importing…)",
    back: "← 商品一覧へ (Back to products)",
    templateXlsx: "Excelのひな形をダウンロード (Template .xlsx)",
    templateCsv: "CSV (.csv)",
    info: "ファイルには SKU（またはBarcode）、Type、Quantity、Note の列が必要です。Type が in は入庫（加算）、count は棚卸（数えた数量に合わせる。メモ必須）です。先にプレビューを表示し、確定するまで何も保存されません。1行でも誤りがあると全体を取り込みません (The file needs SKU (or Barcode), Type and Quantity columns, plus Note. Type in adds to the stock; type count sets the stock to the counted number and needs a note. You see a preview first; nothing is saved until you confirm, and if even one row is wrong nothing is imported)",
    summary: (c: { total: number; ok: number; unchanged: number; errors: number }) =>
      `全${c.total}行 · 在庫変更 ${c.ok} · 変更なし ${c.unchanged} · エラー ${c.errors} (${c.total} rows · ${c.ok} will change · ${c.unchanged} unchanged · ${c.errors} with problems)`,
    onlyProblems: "エラー行のみ表示 (Show only problems)",
    line: "行 (Row)",
    sku: "SKU",
    name: "商品名 (Name)",
    type: "種別 (Type)",
    stockIn: "入庫 (Stock in)",
    count: "棚卸 (Count)",
    quantity: "数量 (Qty)",
    change: "在庫 (Stock)",
    note: "メモ (Note)",
    result: "結果 (Result)",
    ok: "OK (OK)",
    unchanged: "変更なし (No change)",
    done: (applied: number, unchanged: number) =>
      `${applied}行を取り込み、${unchanged}行をスキップしました (Imported ${applied} rows, skipped ${unchanged})`,
    fixFile: "ファイルを修正して、もう一度選択してください (Fix the file and choose it again)",
  },
} as const;

export function ImportForm({ lang }: { lang: Lang }) {
  const t = text[lang];
  const [file, setFile] = useState<File | null>(null);
  const [response, setResponse] = useState<ImportResponse | null>(null);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [pending, startTransition] = useTransition();
  const [step, setStep] = useState<"check" | "import">("check");
  const input = useRef<HTMLInputElement>(null);

  function run(action: typeof previewStockImport, which: "check" | "import") {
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
        <a href="/api/stock/import/template?format=xlsx" className={buttonClasses("neutral")}>{t.templateXlsx}</a>
        <a href="/api/stock/import/template?format=csv" className={buttonClasses("neutral")}>{t.templateCsv}</a>
      </div>

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2">
          <label htmlFor="stock-file" className="text-sm font-semibold">{t.file}</label>
          <InfoTip text={t.info} />
        </div>
        <input
          ref={input}
          id="stock-file"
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
            onClick={() => run(previewStockImport, "check")}
            className={`${buttonClasses("search")} disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {pending && step === "check" ? t.checking : t.check}
          </button>
          {canConfirm ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => run(applyStockImport, "import")}
              className={`${buttonClasses("success")} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {pending && step === "import" ? t.importing : t.confirm}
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
            <p
              role="status"
              className={`text-sm font-semibold ${preview.counts.errors > 0 ? "text-red-700" : "text-slate-700"}`}
            >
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
                  <th className="px-3 py-3">{t.type}</th>
                  <th className="px-3 py-3 text-right">{t.quantity}</th>
                  <th className="px-3 py-3 text-right">{t.change}</th>
                  <th className="px-3 py-3">{t.note}</th>
                  <th className="px-3 py-3">{t.result}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <tr key={row.line} data-status={row.status} className={row.status === "error" ? "bg-red-50" : row.status === "unchanged" ? "text-slate-400" : ""}>
                    <td className="px-4 py-2">{row.line}</td>
                    <td className="px-3 py-2 font-mono text-xs">{row.sku}</td>
                    <td className="px-3 py-2">{row.name ?? "—"}</td>
                    <td className="px-3 py-2">{row.mode === "stock_in" ? t.stockIn : row.mode === "adjustment" ? t.count : "—"}</td>
                    <td className="px-3 py-2 text-right">{row.quantity ?? "—"}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {row.before !== null && row.after !== null ? `${row.before} → ${row.after}` : "—"}
                    </td>
                    <td className="px-3 py-2">{row.note ?? "—"}</td>
                    <td className="px-3 py-2">
                      {row.status === "ok" ? (
                        <span className="font-semibold text-emerald-700">{t.ok}</span>
                      ) : (
                        <span className={row.status === "error" ? "font-semibold text-red-700" : ""}>{row.message}</span>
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
