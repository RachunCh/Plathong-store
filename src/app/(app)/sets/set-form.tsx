"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { InfoTip } from "@/components/info-tip";
import { Icon, Panel } from "@/components/panel";
import { StatusToggle, TextField } from "@/components/form-controls";
import { buttonClasses } from "@/components/pill-button";
import { Highlight, SearchCombobox } from "@/components/search-combobox";
import type { Lang } from "@/lib/language";
import { saveProductSet } from "@/server/sets/actions";
import type { SetDetail } from "@/server/sets/service";

// Matches what /api/products/suggest returns (only these fields are used).
type Suggestion = {
  id: string;
  sku: string;
  nameTh: string;
  nameJa: string;
  barcode: string | null;
  standardPrice: number;
  soldByWeight: boolean;
};

type Row = { productId: string; sku: string; nameTh: string; nameJa: string; standardPrice: number; quantity: string; price: string };

const text = {
  th: {
    nameTh: "ชื่อเซ็ตภาษาไทย (Thai set name)",
    nameJa: "ชื่อเซ็ตภาษาญี่ปุ่น (Japanese set name)",
    active: "ใช้งาน (Active)",
    inactive: "ปิดใช้งาน (Inactive)",
    infoActive: "เซ็ตไม่มีวันหมดอายุ ปิดใช้งานเพื่อหยุดขาย พนักงานหน้าร้านค้นหาเซ็ตด้วยชื่อ (A set has no expiry; switch it off to stop selling it. Staff find a set at the register by its name)",
    searchTitle: "เลือกสินค้าในเซ็ต (Choose the products in the set)",
    searchLabel: "ค้นหาสินค้า (Search a product)",
    searchPlaceholder: "พิมพ์ชื่อ SKU หรือบาร์โค้ด แล้วเลือกจากรายการ (Type a name, SKU or barcode and choose)",
    searchInfo: "เลือกสินค้าแล้วใส่จำนวนในเซ็ต (ค่าเริ่มต้น 1) และราคาของสินค้าแต่ละชิ้นในเซ็ต ราคารวมภาษี เป็นเยนเต็มหน่วย สินค้าชั่งขายใส่ในเซ็ตไม่ได้ (Choose a product, then type how many of it one set holds (default 1) and its price inside the set: tax-included whole yen. Products sold by weight can't be in a set)",
    empty: "ไม่พบสินค้า (No products found)",
    searching: "กำลังค้นหา… (Searching…)",
    notFound: "ไม่พบสินค้านี้ (No product found for that code)",
    several: "มีสินค้าที่ตรงหลายรายการ กรุณาเลือกจากรายการ (Several products match; choose one from the list)",
    already: (sku: string) => `${sku} อยู่ในเซ็ตแล้ว (is already in the set)`,
    weighed: (sku: string) => `${sku} เป็นสินค้าชั่งขาย ใส่ในเซ็ตไม่ได้ (is sold by weight and can't be in a set)`,
    full: (n: number) => `เซ็ตมีสินค้าได้สูงสุด ${n} รายการ (A set holds up to ${n} products)`,
    listTitle: "สินค้าในเซ็ต (Products in the set)",
    none: "ยังไม่ได้เลือกสินค้า ค้นหาเพื่อเพิ่ม (Nothing chosen yet; search to add)",
    product: "สินค้า (Product)",
    regular: "ราคาปกติ (Regular price)",
    quantity: "จำนวนในเซ็ต (Quantity)",
    price: "ราคาในเซ็ต/ชิ้น (Set price each)",
    subtotal: "รวม (Subtotal)",
    remove: "เอาออก (Remove)",
    setTotal: "ราคาเซ็ต (Set price)",
    regularTotal: "ราคาปกติรวม (Regular total)",
    saving: "ถูกกว่า (You save)",
    dearer: "แพงกว่าราคาปกติ (Dearer than the regular total)",
    badQuantity: "จำนวนต้องเป็นเลขเต็ม 1-99 (Whole number from 1 to 99)",
    badPrice: "ราคาต้องเป็นเยนเต็มหน่วย และมากกว่า ¥0 (Whole yen above ¥0)",
    save: "บันทึก (Save)",
    add: "เพิ่มเซ็ต (Add set)",
    pending: "กำลังบันทึก… (Saving…)",
    cancel: "ยกเลิก (Cancel)",
    blocked: "ยังบันทึกไม่ได้ เพราะ (Can't save yet because):",
    blockName: "ยังไม่ได้ใส่ชื่อเซ็ตทั้งสองภาษา (Both set names are needed)",
    blockNone: "ยังไม่ได้เลือกสินค้า (No product chosen)",
    blockRows: "มีจำนวนหรือราคาที่ไม่ถูกต้อง (A quantity or a price is not valid)",
    count: (n: number, max: number) => `${n} / ${max} รายการ (products)`,
  },
  ja: {
    nameTh: "セット名（タイ語） (Thai set name)",
    nameJa: "セット名（日本語） (Japanese set name)",
    active: "有効 (Active)",
    inactive: "無効 (Inactive)",
    infoActive: "セットに有効期限はありません。販売をやめるときは無効にします。レジではセット名で検索します (A set has no expiry; switch it off to stop selling it. Staff find a set at the register by its name)",
    searchTitle: "セットに入れる商品を選ぶ (Choose the products in the set)",
    searchLabel: "商品を検索 (Search a product)",
    searchPlaceholder: "名前・SKU・バーコードを入力して選択 (Type a name, SKU or barcode and choose)",
    searchInfo: "商品を選び、セット内の数量（初期値1）とセット内での価格を入力します。価格は税込の整数（円）です。計り売り商品はセットに入れられません (Choose a product, then type how many of it one set holds (default 1) and its price inside the set: tax-included whole yen. Products sold by weight can't be in a set)",
    empty: "商品が見つかりません (No products found)",
    searching: "検索中… (Searching…)",
    notFound: "この商品は見つかりません (No product found for that code)",
    several: "複数の商品が一致します。リストから選んでください (Several products match; choose one from the list)",
    already: (sku: string) => `${sku} はすでにセットに入っています (is already in the set)`,
    weighed: (sku: string) => `${sku} は計り売り商品のため、セットに入れられません (is sold by weight and can't be in a set)`,
    full: (n: number) => `セットには${n}商品まで入れられます (A set holds up to ${n} products)`,
    listTitle: "セット内の商品 (Products in the set)",
    none: "商品が選ばれていません。検索して追加してください (Nothing chosen yet; search to add)",
    product: "商品 (Product)",
    regular: "通常価格 (Regular price)",
    quantity: "セット内の数量 (Quantity)",
    price: "セット内の単価 (Set price each)",
    subtotal: "小計 (Subtotal)",
    remove: "外す (Remove)",
    setTotal: "セット価格 (Set price)",
    regularTotal: "通常価格の合計 (Regular total)",
    saving: "お得額 (You save)",
    dearer: "通常価格より高くなっています (Dearer than the regular total)",
    badQuantity: "1〜99の整数 (Whole number from 1 to 99)",
    badPrice: "0円より大きい整数 (Whole yen above ¥0)",
    save: "保存 (Save)",
    add: "セットを追加 (Add set)",
    pending: "保存中… (Saving…)",
    cancel: "キャンセル (Cancel)",
    blocked: "まだ保存できません。理由 (Can't save yet because):",
    blockName: "セット名を両方の言語で入力してください (Both set names are needed)",
    blockNone: "商品が選ばれていません (No product chosen)",
    blockRows: "数量または価格が正しくありません (A quantity or a price is not valid)",
    count: (n: number, max: number) => `${n} / ${max} 商品 (products)`,
  },
} as const;

const yen = (value: number) => `¥${value.toLocaleString("ja-JP")}`;
const whole = (value: string): number | null => {
  const normalized = value.normalize("NFKC").replace(/[,\s]/g, "");
  return /^\d{1,9}$/.test(normalized) ? Number(normalized) : null;
};
const quantityOf = (row: Row) => {
  const quantity = whole(row.quantity);
  return quantity !== null && quantity >= 1 && quantity <= 99 ? quantity : null;
};
const priceOf = (row: Row) => {
  const price = whole(row.price);
  return price !== null && price >= 1 && price <= 99_999_999 ? price : null;
};

export function SetForm({ lang, maxItems, set }: { lang: Lang; maxItems: number; set?: SetDetail }) {
  const t = text[lang];
  const [nameTh, setNameTh] = useState(set?.nameTh ?? "");
  const [nameJa, setNameJa] = useState(set?.nameJa ?? "");
  const [isActive, setIsActive] = useState(set?.isActive ?? true);
  const initial: Row[] = (set?.items ?? []).map((item) => ({
    productId: item.productId,
    sku: item.sku,
    nameTh: item.nameTh,
    nameJa: item.nameJa,
    standardPrice: item.standardPrice,
    quantity: String(item.quantity),
    price: String(item.price),
  }));
  const [rows, setRows] = useState<Row[]>(initial);
  // The list as it is this very moment: a scanner can send the next code before React has drawn the last.
  const rowsRef = useRef<Row[]>(initial);
  const commit = (next: Row[]) => {
    rowsRef.current = next;
    setRows(next);
  };
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<{ message: string; productId?: string; field?: "names" } | null>(null);
  const savingLock = useRef(false);

  // The price box of a product that was just added gets the cursor (its quantity already says 1).
  const [focusRow, setFocusRow] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => {
    if (focusRow) document.querySelector<HTMLInputElement>(`input[data-price-for="${focusRow.id}"]`)?.focus();
  }, [focusRow]);

  function add(item: Suggestion) {
    setFailure(null);
    const current = rowsRef.current;
    if (current.some((row) => row.productId === item.id)) {
      setNotice(t.already(item.sku));
      setFocusRow((previous) => ({ id: item.id, n: (previous?.n ?? 0) + 1 }));
      return;
    }
    if (item.soldByWeight) {
      setNotice(t.weighed(item.sku));
      return;
    }
    if (current.length >= maxItems) {
      setNotice(t.full(maxItems));
      return;
    }
    setNotice(null);
    commit([...current, { productId: item.id, sku: item.sku, nameTh: item.nameTh, nameJa: item.nameJa, standardPrice: item.standardPrice, quantity: "1", price: String(item.standardPrice) }]);
    setFocusRow((previous) => ({ id: item.id, n: (previous?.n ?? 0) + 1 }));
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

  const change = (productId: string, patch: Partial<Row>) => {
    setFailure(null);
    commit(rowsRef.current.map((row) => (row.productId === productId ? { ...row, ...patch } : row)));
  };
  const remove = (productId: string) => {
    setFailure(null);
    commit(rowsRef.current.filter((row) => row.productId !== productId));
  };

  const namesOk = nameTh.trim() !== "" && nameJa.trim() !== "";
  const rowsOk = rows.every((row) => quantityOf(row) !== null && priceOf(row) !== null);
  const canSave = namesOk && rows.length > 0 && rowsOk && !saving;
  const blockers = [...(namesOk ? [] : [t.blockName]), ...(rows.length === 0 ? [t.blockNone] : !rowsOk ? [t.blockRows] : [])];

  const setTotal = rows.reduce((sum, row) => sum + (quantityOf(row) ?? 0) * (priceOf(row) ?? 0), 0);
  const regularTotal = rows.reduce((sum, row) => sum + (quantityOf(row) ?? 0) * row.standardPrice, 0);

  async function save() {
    if (!canSave || savingLock.current) return;
    savingLock.current = true;
    setSaving(true);
    setFailure(null);
    try {
      // On success the action sends the browser back to the list; only a refusal comes back here.
      const response = await saveProductSet({
        id: set?.id ?? null,
        nameTh,
        nameJa,
        isActive,
        items: rows.map((row) => ({ productId: row.productId, quantity: quantityOf(row), price: priceOf(row) })),
      });
      if (response) setFailure({ message: response.message, productId: response.productId, field: response.field });
    } catch {
      setFailure({ message: "ERROR" });
    } finally {
      savingLock.current = false;
      setSaving(false);
    }
  }

  const name = (row: { nameTh: string; nameJa: string }) => (lang === "th" ? row.nameTh : row.nameJa);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Panel icon="layers" title={set ? (lang === "th" ? set.nameTh : set.nameJa) : t.add} tone="emerald">
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <TextField
            name="nameTh"
            label={t.nameTh}
            value={nameTh}
            onChange={(event) => {
              setFailure(null);
              setNameTh(event.target.value);
            }}
            error={failure?.field === "names" ? failure.message : undefined}
            required
            maxLength={200}
          />
          <TextField
            name="nameJa"
            label={t.nameJa}
            value={nameJa}
            onChange={(event) => {
              setFailure(null);
              setNameJa(event.target.value);
            }}
            error={failure?.field === "names" ? failure.message : undefined}
            required
            maxLength={200}
          />
          <div className="flex items-end pb-1.5">
            <StatusToggle name="isActive" labels={{ active: t.active, inactive: t.inactive }} info={t.infoActive} defaultChecked={isActive} onChange={setIsActive} />
          </div>
        </div>
      </Panel>

      <Panel icon="scan" title={t.searchTitle} tone="indigo" badge={<InfoTip text={t.searchInfo} />}>
        <div className="p-4">
          <SearchCombobox<Suggestion>
            endpoint="/api/products/suggest"
            label={t.searchLabel}
            placeholder={t.searchPlaceholder}
            emptyText={t.empty}
            loadingText={t.searching}
            hideLabel
            clearOnSelect
            onSelect={add}
            onEnter={onEnter}
            renderItem={(item, query) => (
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold"><Highlight value={name(item)} query={query} /></p>
                  <p className="truncate font-mono text-xs text-slate-500"><Highlight value={item.sku} query={query} /></p>
                </div>
                <p className="shrink-0 text-sm font-semibold">{yen(item.standardPrice)}{item.soldByWeight ? "/kg" : ""}</p>
              </div>
            )}
          />
          {notice ? <p role="status" className="mt-2 rounded-lg bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-800">{notice}</p> : null}
        </div>
      </Panel>

      <Panel
        icon="box"
        title={t.listTitle}
        tone="sky"
        badge={<span className="rounded-full bg-sky-600 px-2 py-0.5 text-xs font-bold text-white" data-testid="set-count">{t.count(rows.length, maxItems)}</span>}
      >
        {rows.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">{t.none}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-sm" data-testid="set-items">
              <thead className="border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-2 text-left">{t.product}</th>
                  <th className="px-3 py-2 text-right">{t.regular}</th>
                  <th className="px-3 py-2 text-right">{t.quantity}</th>
                  <th className="px-3 py-2 text-right">{t.price}</th>
                  <th className="px-3 py-2 text-right">{t.subtotal}</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => {
                  const quantity = quantityOf(row);
                  const price = priceOf(row);
                  const failed = failure?.productId === row.productId;
                  return (
                    <tr key={row.productId} data-sku={row.sku} className={failed ? "bg-red-50" : ""}>
                      <td className="px-4 py-2">
                        <p className="font-semibold">{name(row)}</p>
                        <p className="font-mono text-xs text-slate-500">{row.sku}</p>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-500">{yen(row.standardPrice)}</td>
                      <td className="px-3 py-2 text-right">
                        <input
                          aria-label={`${t.quantity} ${row.sku}`}
                          inputMode="numeric"
                          autoComplete="off"
                          value={row.quantity}
                          onChange={(event) => change(row.productId, { quantity: event.target.value })}
                          onFocus={(event) => event.currentTarget.select()}
                          className={`h-9 w-20 rounded-lg border px-2 text-right ${quantity === null ? "border-red-400 bg-red-50" : "border-line"}`}
                        />
                        {quantity === null ? <p role="alert" className="mt-0.5 text-xs font-semibold text-red-600">{t.badQuantity}</p> : null}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <input
                          data-price-for={row.productId}
                          aria-label={`${t.price} ${row.sku}`}
                          inputMode="numeric"
                          autoComplete="off"
                          value={row.price}
                          onChange={(event) => change(row.productId, { price: event.target.value })}
                          onFocus={(event) => event.currentTarget.select()}
                          onKeyDown={(event) => {
                            // Enter goes back to the search box for the next product.
                            if (event.key !== "Enter") return;
                            event.preventDefault();
                            document.querySelector<HTMLInputElement>('input[role="combobox"]')?.focus();
                          }}
                          className={`h-9 w-28 rounded-lg border px-2 text-right ${price === null || failed ? "border-red-400 bg-red-50" : "border-line"}`}
                        />
                        {price === null ? <p role="alert" className="mt-0.5 text-xs font-semibold text-red-600">{t.badPrice}</p> : null}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums" data-testid="row-subtotal">{quantity !== null && price !== null ? yen(quantity * price) : "—"}</td>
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
            <dl className="ml-auto w-full max-w-xs space-y-1 border-t border-slate-100 p-4 text-sm">
              <div className="flex justify-between"><dt className="text-slate-500">{t.regularTotal}</dt><dd className="tabular-nums" data-testid="regular-total">{yen(regularTotal)}</dd></div>
              <div className="flex justify-between font-bold"><dt>{t.setTotal}</dt><dd className="tabular-nums" data-testid="set-total">{yen(setTotal)}</dd></div>
              {regularTotal > setTotal ? (
                <div className="flex justify-between text-emerald-700"><dt>{t.saving}</dt><dd className="tabular-nums">{yen(regularTotal - setTotal)}</dd></div>
              ) : setTotal > regularTotal ? (
                <p className="text-xs font-semibold text-amber-700">{t.dearer}</p>
              ) : null}
            </dl>
          </div>
        )}
      </Panel>

      {failure && !failure.field ? (
        <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800" data-testid="set-error">{failure.message}</div>
      ) : null}
      {blockers.length > 0 && !saving ? (
        <div data-testid="set-blockers" className="space-y-1 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">{t.blocked}</p>
          <ul className="list-disc pl-5">{blockers.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={!canSave} onClick={() => void save()} className={`${buttonClasses(set ? "primary" : "success")} disabled:cursor-not-allowed disabled:opacity-50`}>
          <Icon name="check" className="size-3.5" />
          {saving ? t.pending : set ? t.save : t.add}
        </button>
        <Link href="/sets" className={buttonClasses("neutral")}>
          <Icon name="close" className="size-3.5" />
          {t.cancel}
        </Link>
      </div>
    </div>
  );
}
