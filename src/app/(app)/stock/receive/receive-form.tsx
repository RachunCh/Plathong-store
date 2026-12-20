"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon, Panel } from "@/components/panel";
import { buttonClasses } from "@/components/pill-button";
import { Highlight, SearchCombobox } from "@/components/search-combobox";
import { InfoTip } from "@/components/info-tip";
import type { Lang } from "@/lib/language";
import { type ReceiveResponse, saveStockReceipt } from "@/server/stock/receive-actions";

// Matches what /api/products/suggest returns (only these fields are used).
type Suggestion = {
  id: string;
  sku: string;
  nameTh: string;
  nameJa: string;
  barcode: string | null;
  stockQuantity: number;
  soldByWeight: boolean;
  imageUrl: string | null;
};

type Row = { productId: string; sku: string; nameTh: string; nameJa: string; stock: number; soldByWeight: boolean; quantity: string };

const text = {
  th: {
    searchTitle: "เลือกสินค้าที่รับเข้า (Choose the products received)",
    searchLabel: "ค้นหาหรือสแกนสินค้า (Search or scan a product)",
    searchPlaceholder: "พิมพ์ชื่อ SKU หรือบาร์โค้ด แล้วเลือกจากรายการ (Type a name, SKU or barcode and choose)",
    searchInfo: "เลือกสินค้าแล้วใส่จำนวนที่รับเข้า จำนวนจะถูกบวกเข้ากับสต็อกปัจจุบัน เครื่องสแกนบาร์โค้ดใช้ได้ สินค้าที่ซ้ำจะไม่ถูกเพิ่มอีก (Choose a product and type the quantity received; it is added to the current stock. A barcode scanner works. A product already in the list is not added twice)",
    empty: "ไม่พบสินค้า (No products found)",
    searching: "กำลังค้นหา… (Searching…)",
    notFound: "ไม่พบสินค้านี้ (No product found for that code)",
    several: "มีสินค้าที่ตรงหลายรายการ กรุณาเลือกจากรายการ (Several products match; choose one from the list)",
    already: (sku: string) => `${sku} อยู่ในรายการแล้ว (is already in the list)`,
    full: (n: number) => `เลือกได้สูงสุด ${n} รายการ (You can choose up to ${n} products)`,
    listTitle: "รายการรับเข้า (Products to receive)",
    none: "ยังไม่ได้เลือกสินค้า ค้นหาหรือสแกนเพื่อเพิ่ม (Nothing chosen yet; search or scan to add)",
    product: "สินค้า (Product)",
    current: "สต็อกปัจจุบัน (Current stock)",
    quantity: "จำนวนที่รับเข้า (Quantity received)",
    after: "สต็อกหลังรับเข้า (Stock after)",
    remove: "เอาออก (Remove)",
    note: "หมายเหตุ ไม่บังคับ (Note, optional)",
    notePlaceholder: "เช่น รับของจากซัพพลายเออร์ (e.g. delivery from supplier)",
    save: "บันทึก (Save)",
    saving: "กำลังบันทึก… (Saving…)",
    cancel: "ยกเลิก (Cancel)",
    discard: (n: number) => `ทิ้งรายการ ${n} รายการที่ยังไม่ได้บันทึก? (Discard the ${n} products not saved yet?)`,
    count: (n: number, max: number) => `${n} / ${max} รายการ (products)`,
    blocked: "ยังบันทึกไม่ได้ เพราะ (Can't save yet because):",
    blockNone: "ยังไม่ได้เลือกสินค้า (No product chosen)",
    blockQty: "มีจำนวนที่ไม่ถูกต้อง ต้องมากกว่า 0 (A quantity is not valid; it must be above 0)",
    wholeOnly: "ต้องเป็นจำนวนเต็ม (Whole number only)",
    invalid: "จำนวนไม่ถูกต้อง (Invalid quantity)",
    kgNote: "สินค้าชั่งขาย: ใส่เป็นกก. ทศนิยมได้ไม่เกิน 3 ตำแหน่ง (Weighed product: kg, up to 3 decimals)",
    doneTitle: "บันทึกการรับสินค้าเข้าแล้ว (Stock received)",
    doneCount: (n: number) => `${n} รายการ (products)`,
    before: "ก่อน (Before)",
    more: "รับสินค้าเข้าเพิ่ม (Receive more)",
    toProducts: "ไปที่รายการสินค้า (Go to products)",
  },
  ja: {
    searchTitle: "入庫する商品を選ぶ (Choose the products received)",
    searchLabel: "商品を検索／スキャン (Search or scan a product)",
    searchPlaceholder: "名前・SKU・バーコードを入力して選択 (Type a name, SKU or barcode and choose)",
    searchInfo: "商品を選び、入庫した数量を入力します。数量は現在の在庫に加算されます。バーコードスキャナも使えます。すでにリストにある商品は重複して追加されません (Choose a product and type the quantity received; it is added to the current stock. A barcode scanner works. A product already in the list is not added twice)",
    empty: "商品が見つかりません (No products found)",
    searching: "検索中… (Searching…)",
    notFound: "該当する商品がありません (No product found for that code)",
    several: "複数の商品が一致しました。リストから選んでください (Several products match; choose one from the list)",
    already: (sku: string) => `${sku} はすでにリストにあります (is already in the list)`,
    full: (n: number) => `選べるのは最大${n}商品です (You can choose up to ${n} products)`,
    listTitle: "入庫リスト (Products to receive)",
    none: "商品が選ばれていません。検索またはスキャンして追加してください (Nothing chosen yet; search or scan to add)",
    product: "商品 (Product)",
    current: "現在の在庫 (Current stock)",
    quantity: "入庫数 (Quantity received)",
    after: "入庫後の在庫 (Stock after)",
    remove: "削除 (Remove)",
    note: "メモ（任意） (Note, optional)",
    notePlaceholder: "例：仕入先からの納品 (e.g. delivery from supplier)",
    save: "保存 (Save)",
    saving: "保存中… (Saving…)",
    cancel: "キャンセル (Cancel)",
    discard: (n: number) => `保存していない${n}商品を破棄しますか？ (Discard the ${n} products not saved yet?)`,
    count: (n: number, max: number) => `${n} / ${max} 商品 (products)`,
    blocked: "まだ保存できません (Can't save yet because):",
    blockNone: "商品が選ばれていません (No product chosen)",
    blockQty: "数量が正しくありません。0より大きい値にしてください (A quantity is not valid; it must be above 0)",
    wholeOnly: "整数のみ (Whole number only)",
    invalid: "数量が正しくありません (Invalid quantity)",
    kgNote: "計り売り商品：kgで入力、小数点以下3桁まで (Weighed product: kg, up to 3 decimals)",
    doneTitle: "入庫を保存しました (Stock received)",
    doneCount: (n: number) => `${n} 商品 (products)`,
    before: "前 (Before)",
    more: "続けて入庫 (Receive more)",
    toProducts: "商品一覧へ (Go to products)",
  },
} as const;

// A quantity: whole numbers, or up to 3 decimals for a product sold by weight, above 0.
function quantityProblem(row: Row): "invalid" | "whole" | null {
  const value = row.quantity.trim();
  if (!/^\d{1,7}(\.\d{1,3})?$/.test(value) || Number(value) <= 0) return "invalid";
  if (!row.soldByWeight && !Number.isInteger(Number(value))) return "whole";
  return null;
}

const round = (value: number) => Math.round(value * 1000) / 1000;

export function ReceiveForm({ lang, maxLines }: { lang: Lang; maxLines: number }) {
  const t = text[lang];
  const [rows, setRows] = useState<Row[]>([]);
  // The list as it is this very moment: a scanner can send the next code before React has drawn the last.
  const rowsRef = useRef<Row[]>([]);
  const commit = (next: Row[]) => {
    rowsRef.current = next;
    setRows(next);
  };
  const [note, setNote] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<{ message: string; productId?: string } | null>(null);
  const [done, setDone] = useState<Extract<ReceiveResponse, { status: "ok" }> | null>(null);
  const [searchKey, setSearchKey] = useState(0);
  const savingLock = useRef(false);

  // Which row's quantity box gets the cursor once it is drawn (after a product was added or picked again).
  const [focusRow, setFocusRow] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => {
    if (focusRow) document.querySelector<HTMLInputElement>(`input[data-quantity-for="${focusRow.id}"]`)?.focus();
  }, [focusRow]);
  const focusQuantity = (productId: string) => setFocusRow((previous) => ({ id: productId, n: (previous?.n ?? 0) + 1 }));

  function add(item: Suggestion) {
    setFailure(null);
    const current = rowsRef.current;
    if (current.some((row) => row.productId === item.id)) {
      setNotice(t.already(item.sku));
      focusQuantity(item.id);
      return;
    }
    if (current.length >= maxLines) {
      setNotice(t.full(maxLines));
      return;
    }
    setNotice(null);
    commit([...current, { productId: item.id, sku: item.sku, nameTh: item.nameTh, nameJa: item.nameJa, stock: item.stockQuantity, soldByWeight: item.soldByWeight, quantity: "" }]);
    focusQuantity(item.id);
  }

  function onEnter(query: string, found: Suggestion[]): boolean {
    const wanted = query.normalize("NFKC").trim();
    const exact = found.find((item) => item.sku.toLowerCase() === wanted.toLowerCase() || item.barcode === wanted);
    const pick = exact ?? (found.length === 1 ? found[0] : undefined);
    if (pick) {
      add(pick);
      return true;
    }
    setNotice(found.length === 0 ? t.notFound : t.several);
    return false;
  }

  const setQuantity = (productId: string, quantity: string) => {
    setFailure(null);
    commit(rowsRef.current.map((row) => (row.productId === productId ? { ...row, quantity } : row)));
  };
  const remove = (productId: string) => {
    setFailure(null);
    commit(rowsRef.current.filter((row) => row.productId !== productId));
  };

  const anyBad = rows.some((row) => quantityProblem(row) !== null);
  const canSave = rows.length > 0 && !anyBad && !saving;
  const blockers = rows.length === 0 ? [t.blockNone] : anyBad ? [t.blockQty] : [];

  async function save() {
    if (!canSave || savingLock.current) return;
    savingLock.current = true;
    setSaving(true);
    setFailure(null);
    try {
      const response = await saveStockReceipt({ lines: rows.map((row) => ({ productId: row.productId, quantity: row.quantity.trim() })), note });
      if (response.status === "ok") setDone(response);
      else setFailure({ message: response.message, productId: response.productId });
    } catch {
      setFailure({ message: "ERROR" });
    } finally {
      savingLock.current = false;
      setSaving(false);
    }
  }

  function startOver() {
    commit([]);
    setNote("");
    setNotice(null);
    setFailure(null);
    setDone(null);
    setSearchKey((value) => value + 1);
  }

  const name = (row: { nameTh: string; nameJa: string }) => (lang === "th" ? row.nameTh : row.nameJa);

  if (done) {
    const byId = new Map(rows.map((row) => [row.productId, row]));
    return (
      <section role="status" className="mx-auto max-w-3xl space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-6" data-testid="receive-done">
        <div className="text-center">
          <p className="text-xl font-bold text-emerald-800">{t.doneTitle}</p>
          <p className="text-sm text-slate-600">{t.doneCount(done.lines.length)}</p>
        </div>
        <div className="max-h-96 overflow-auto rounded-xl bg-white">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white text-xs text-slate-500">
              <tr><th className="px-3 py-2 text-left">{t.product}</th><th className="px-3 py-2 text-right">{t.before}</th><th className="px-3 py-2 text-right">{t.quantity}</th><th className="px-3 py-2 text-right">{t.after}</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {done.lines.map((line) => (
                <tr key={line.productId}>
                  <td className="px-3 py-1.5"><span className="font-mono text-xs text-slate-500">{line.sku}</span> {byId.get(line.productId) ? name(byId.get(line.productId)!) : ""}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{line.before}</td>
                  <td className="px-3 py-1.5 text-right font-semibold tabular-nums text-emerald-700">+{line.change}</td>
                  <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{line.after}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button type="button" onClick={startOver} className={buttonClasses("success")}>
            <Icon name="plus" className="size-3.5" />
            {t.more}
          </button>
          <Link href="/products" className={buttonClasses("ghost")}>
            <Icon name="box" className="size-3.5" />
            {t.toProducts}
          </Link>
        </div>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Panel icon="scan" title={t.searchTitle} tone="indigo" badge={<InfoTip text={t.searchInfo} />}>
        <div className="p-4">
          <SearchCombobox<Suggestion>
            key={searchKey}
            endpoint="/api/products/suggest"
            label={t.searchLabel}
            placeholder={t.searchPlaceholder}
            emptyText={t.empty}
            loadingText={t.searching}
            hideLabel
            autoFocus
            clearOnSelect
            scanLang={lang}
            onSelect={add}
            onEnter={onEnter}
            renderItem={(item, query) => (
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold"><Highlight value={name(item)} query={query} /></p>
                  <p className="truncate font-mono text-xs text-slate-500"><Highlight value={item.sku} query={query} /></p>
                </div>
                <p className="shrink-0 text-xs text-slate-500">{t.current} {item.stockQuantity}{item.soldByWeight ? " kg" : ""}</p>
              </div>
            )}
          />
          {notice ? <p role="status" className="mt-2 rounded-lg bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-800">{notice}</p> : null}
        </div>
      </Panel>

      <Panel
        icon="layers"
        title={t.listTitle}
        tone="sky"
        badge={<span className="rounded-full bg-sky-600 px-2 py-0.5 text-xs font-bold text-white" data-testid="receive-count">{t.count(rows.length, maxLines)}</span>}
      >
        {rows.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">{t.none}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-sm" data-testid="receive-table">
              <thead className="border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-2 text-left">{t.product}</th>
                  <th className="px-3 py-2 text-right">{t.current}</th>
                  <th className="px-3 py-2 text-right">{t.quantity}</th>
                  <th className="px-3 py-2 text-right">{t.after}</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => {
                  const problem = row.quantity.trim() === "" ? null : quantityProblem(row);
                  const after = quantityProblem(row) === null ? round(row.stock + Number(row.quantity.trim())) : null;
                  const failed = failure?.productId === row.productId;
                  return (
                    <tr key={row.productId} data-sku={row.sku} className={failed ? "bg-red-50" : ""}>
                      <td className="px-4 py-2">
                        <p className="font-semibold">{name(row)}</p>
                        <p className="font-mono text-xs text-slate-500">{row.sku}</p>
                        {row.soldByWeight ? <p className="text-xs text-slate-500">{t.kgNote}</p> : null}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{row.stock}{row.soldByWeight ? " kg" : ""}</td>
                      <td className="px-3 py-2 text-right">
                        <input
                          data-quantity-for={row.productId}
                          aria-label={`${t.quantity} ${row.sku}`}
                          inputMode="decimal"
                          autoComplete="off"
                          value={row.quantity}
                          onChange={(event) => setQuantity(row.productId, event.target.value)}
                          onFocus={(event) => event.currentTarget.select()}
                          onKeyDown={(event) => {
                            // Enter goes back to the search box for the next product.
                            if (event.key !== "Enter") return;
                            event.preventDefault();
                            document.querySelector<HTMLInputElement>('input[role="combobox"]')?.focus();
                          }}
                          className={`h-9 w-28 rounded-lg border px-2 text-right ${problem || failed ? "border-red-400 bg-red-50" : "border-line"}`}
                        />
                        {problem ? <p role="alert" className="mt-0.5 text-xs font-semibold text-red-600">{problem === "whole" ? t.wholeOnly : t.invalid}</p> : null}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums" data-testid="stock-after">{after === null ? "—" : `${after}${row.soldByWeight ? " kg" : ""}`}</td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          aria-label={`${t.remove} ${row.sku}`}
                          onClick={() => remove(row.productId)}
                          className="grid size-8 cursor-pointer place-items-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Icon name="close" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel icon="receipt" title={t.note} tone="slate">
        <div className="p-4">
          <input
            aria-label={t.note}
            value={note}
            maxLength={500}
            autoComplete="off"
            placeholder={t.notePlaceholder}
            onChange={(event) => setNote(event.target.value)}
            className="h-10 w-full rounded-xl border border-line px-3"
          />
        </div>
      </Panel>

      {failure ? (
        <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800" data-testid="receive-error">{failure.message}</div>
      ) : null}
      {blockers.length > 0 && !saving ? (
        <div data-testid="receive-blockers" className="space-y-1 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">{t.blocked}</p>
          <ul className="list-disc pl-5">{blockers.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={!canSave} onClick={() => void save()} className={`${buttonClasses("primary")} disabled:cursor-not-allowed disabled:opacity-50`}>
          <Icon name="check" className="size-3.5" />
          {saving ? t.saving : t.save}
        </button>
        <Link
          href="/products"
          onClick={(event) => {
            if (rows.length > 0 && !window.confirm(t.discard(rows.length))) event.preventDefault();
          }}
          className={buttonClasses("neutral")}
        >
          <Icon name="close" className="size-3.5" />
          {t.cancel}
        </Link>
      </div>
    </div>
  );
}
