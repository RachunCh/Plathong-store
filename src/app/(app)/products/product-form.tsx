"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import {
  CheckboxField,
  FormStatus,
  SelectField,
  StatusToggle,
  SubmitButton,
  TextField,
} from "@/components/form-controls";
import { ImagePicker } from "@/components/image-picker";
import { InfoTip } from "@/components/info-tip";
import { Icon, Panel } from "@/components/panel";
import { buttonClasses } from "@/components/pill-button";
import type { Lang } from "@/lib/language";
import { initialFormState } from "@/server/action-state";
import { saveProduct } from "@/server/products/actions";

export type ProductFormProduct = {
  id: string;
  sku: string;
  barcode: string | null;
  nameTh: string;
  nameJa: string;
  categoryId: string | null;
  taxRateId: string;
  standardPrice: number;
  // Only present when the user may see the cost price.
  costPrice?: number | null;
  stockQuantity: number;
  lowStockThreshold: number;
  soldByWeight: boolean;
  isActive: boolean;
  imageUrl: string | null;
  groupPrices: Record<string, number>;
  pack: {
    packNameId: string;
    contents: number;
    price: number;
    barcode: string | null;
    groupPrices: Record<string, number>;
  } | null;
};

export type ProductFormOptions = {
  categories: { id: string; nameTh: string; nameJa: string; isActive: boolean }[];
  taxRates: { id: string; nameTh: string; nameJa: string; ratePercentage: string; isActive: boolean }[];
  groups: { id: string; name: string }[];
  packNames: { id: string; nameTh: string; nameJa: string; isActive: boolean }[];
  // The tax rate a new product starts with.
  defaultTaxRateId: string;
};

// The user's language first; English is always the second language.
const text = {
  th: {
    sku: "รหัสสินค้า SKU (Product code)",
    barcode: "บาร์โค้ด (Barcode)",
    nameTh: "ชื่อภาษาไทย (Thai name)",
    nameJa: "ชื่อภาษาญี่ปุ่น (Japanese name)",
    category: "หมวดหมู่ (Category)",
    noCategory: "— ไม่ระบุ (None) —",
    tax: "อัตราภาษี (Tax rate)",
    price: "ราคามาตรฐาน รวมภาษี (Standard price, tax included)",
    priceKg: "ราคาต่อกิโลกรัม รวมภาษี (Price per kg, tax included)",
    sellBy: "วิธีขาย (How it is sold)",
    weightNote: "สินค้าชั่งขาย (ผัก เนื้อ ฯลฯ): ราคาด้านบนคือราคาต่อกก. พนักงานขายจะชั่งแล้วใส่น้ำหนักเป็นกก. ที่หน้าขาย และสต็อกนับเป็นกก. (Weighed product, e.g. vegetables: the price above is per kg; the cashier types the weight in kg at the register, and stock is in kg)",
    pieceNote: "ขายเป็นชิ้น: ราคาด้านบนคือราคาต่อชิ้น เปิดสวิตช์ถ้าสินค้านี้ขายตามน้ำหนัก เช่น ผักสด (Sold by the piece: the price above is per piece. Turn the switch on if this product is sold by weight, such as fresh vegetables)",
    cost: "ราคาทุน รวมภาษี (Cost price, tax included)",
    infoCost: "ต้องกรอก ราคาทุนต่อหน่วย (ต่อกก. สำหรับสินค้าชั่งขาย) รวมภาษี รายงานกำไรของเจ้าของคำนวณจากราคานี้ ใส่ 0 ได้ถ้าเป็นของแถม เห็นเฉพาะผู้ที่มีสิทธิ์ดูราคาทุน และไม่แสดงบนใบเสร็จหรือหน้าขาย (Required: the cost per unit, per kg for weighed products, tax included. The Owner's profit report is worked out from it; 0 is fine for gifts. Only visible to users allowed to see costs; never on receipts or at the register)",
    packTitle: "ราคาแพ็ค (Pack price)",
    basicsTitle: "ข้อมูลสินค้า (Product details)",
    pricingTitle: "ราคาและภาษี (Price and tax)",
    stockTitle: "สต็อกและสถานะ (Stock and status)",
    infoPack: "ขายสินค้านี้เป็นแพ็คที่มีราคาเอง เช่น 1 กล่องมี 10 ถุง ราคา ¥3,000 หรือถุง 0.25 กก. ราคา ¥1,200 ที่หน้าขายพนักงานเลือกราคาปกติหรือแพ็ค ขายแพ็คจะหักสต็อกตามจำนวนในแพ็ค เว้นว่างทั้งหมดถ้าไม่มีแพ็ค หน่วยสินค้าจัดการที่เมนูหน่วยสินค้า (Sell this product as a pack with its own price, e.g. a box of 10 bags at ¥3,000, or a 0.25 kg bag at ¥1,200. At the register staff pick the normal price or the pack; a pack takes its contents out of the stock. Leave everything empty for no pack. Pack names are managed on the Pack Names screen)",
    packName: "หน่วยสินค้า (Pack name)",
    noPack: "— ไม่มีแพ็ค (No pack) —",
    packContents: "จำนวนในแพ็ค ชิ้น (Contents, pieces)",
    packContentsKg: "น้ำหนักในแพ็ค กก. (Contents, kg)",
    packPrice: "ราคาแพ็ค รวมภาษี (Pack price, tax included)",
    packBarcode: "บาร์โค้ดของแพ็ค (Pack barcode)",
    packGroupsTitle: "ราคาพิเศษของแพ็คตามกลุ่มลูกค้า (Pack prices by customer group)",
    lowStock: "แจ้งเตือนสต็อกต่ำเมื่อเหลือ (Low-stock alert at)",
    quantity: "จำนวนเริ่มต้น (Opening quantity)",
    quantityKg: "จำนวนเริ่มต้น เป็นกก. (Opening quantity, kg)",
    stock: "สต็อกปัจจุบัน (Current stock)",
    active: "เปิดขายสินค้านี้ (Active)",
    byWeight: "ขายตามน้ำหนัก (Sold by weight)",
    byPiece: "ขายเป็นชิ้น (Sold by piece)",
    infoWeight: "ใช้กับสินค้าที่ชั่งขาย เช่น ผักสด ราคามาตรฐานคือราคาต่อกก. รวมภาษี (เช่น ¥200/กก.) พนักงานชั่งแล้วใส่น้ำหนักเป็นกก. ที่หน้าขาย (เช่น 0.435) ราคา = ราคาต่อกก. × น้ำหนัก สต็อกนับเป็นกก. (For weighed products such as vegetables. The price is per kg, tax included, e.g. ¥200/kg. The cashier types the weight in kg at the register, e.g. 0.435: price = price per kg × weight. Stock is in kg)",
    groupsTitle: "ราคาพิเศษตามกลุ่มลูกค้า (Special prices by group)",
    noGroups: "ยังไม่มีกลุ่มลูกค้า (No customer groups yet)",
    save: "บันทึก (Save)",
    add: "เพิ่มสินค้า (Add product)",
    pending: "กำลังบันทึก… (Saving…)",
    cancel: "ยกเลิก (Cancel)",
    inactiveRate: " (ปิดใช้งาน)",
    infoSku: "ระบบสร้างรหัสให้อัตโนมัติ (PT-000001, PT-000002, …) แก้ไขเองได้ รหัสต้องไม่ซ้ำกัน และตัวพิมพ์เล็กจะถูกแปลงเป็นพิมพ์ใหญ่ (Generated automatically; you can change it. Must be unique; lowercase becomes uppercase)",
    infoBarcode: "ไม่บังคับ หนึ่งสินค้ามีได้หนึ่งบาร์โค้ด และต้องไม่ซ้ำกัน (Optional; one per product, must be unique)",
    infoTax: "ราคาทุกรายการรวมภาษีแล้ว ระบบจะแยกภาษีตามอัตรานี้ตอนออกใบเสร็จ (Prices include tax; tax is extracted at this rate on receipts)",
    infoPrice: "ต้องมากกว่า ¥0 สินค้าฟรีใช้โหมด 'ฟรี' ตอนขาย ไม่ใช่ราคา 0 (Must be above ¥0; free items use the Free mode at sale)",
    infoQuantity: "บันทึกเป็นรายการ 'รับสินค้าเข้า' ในประวัติสต็อก (Recorded as a 'stock in' in the stock history)",
    infoStock: "รับสินค้าเข้าและปรับสต็อกได้ในหน้าสต็อก (Stock in and adjustments are done in the stock screen)",
    openStock: "จัดการสต็อก (Manage stock) →",
    infoGroups: "ปล่อยว่างไว้ = ใช้ราคามาตรฐาน ลูกค้าทั่วไปที่ไม่มีโปรไฟล์ใช้ราคามาตรฐานเสมอ (Leave empty to use the standard price; guests always pay the standard price)",
    photo: {
      choose: "เลือกรูป (Choose photo)",
      change: "เปลี่ยนรูป (Change)",
      remove: "ลบรูป (Remove)",
      undo: "ยกเลิกการลบ (Undo)",
      empty: "ยังไม่มีรูป (No photo)",
      failed: "อ่านรูปไม่ได้ ลองรูปอื่น (Can't read this photo)",
      view: "ดูรูปขนาดเต็ม (View photo)",
      close: "ปิด (Close)",
    },
  },
  ja: {
    sku: "商品コード SKU (Product code)",
    barcode: "バーコード (Barcode)",
    nameTh: "タイ語名 (Thai name)",
    nameJa: "日本語名 (Japanese name)",
    category: "カテゴリ (Category)",
    noCategory: "— なし (None) —",
    tax: "税率 (Tax rate)",
    price: "標準価格・税込 (Standard price, tax included)",
    priceKg: "1kgあたりの価格・税込 (Price per kg, tax included)",
    sellBy: "販売方法 (How it is sold)",
    weightNote: "量り売り商品（野菜・肉など）：上の価格は1kgあたりです。レジで店員が重さをkgで入力し、在庫もkgで管理します (Weighed product, e.g. vegetables: the price above is per kg; the cashier types the weight in kg at the register, and stock is in kg)",
    pieceNote: "個数売り：上の価格は1個あたりです。生鮮野菜など量り売りの商品はスイッチをオンにしてください (Sold by the piece: the price above is per piece. Turn the switch on if this product is sold by weight, such as fresh vegetables)",
    cost: "仕入原価・税込 (Cost price, tax included)",
    infoCost: "必須です。1個あたり（計り売りは1kgあたり）の仕入原価・税込。オーナーの利益レポートはこの金額で計算されます。景品などは0で構いません。仕入原価を閲覧できる権限のあるユーザーだけに表示され、レシートやレジには表示されません (Required: the cost per unit, per kg for weighed products, tax included. The Owner's profit report is worked out from it; 0 is fine for gifts. Only visible to users allowed to see costs; never on receipts or at the register)",
    packTitle: "パック価格 (Pack price)",
    basicsTitle: "商品情報 (Product details)",
    pricingTitle: "価格と税 (Price and tax)",
    stockTitle: "在庫と状態 (Stock and status)",
    infoPack: "この商品を専用価格のパックとしても販売します。例：袋10個入りの箱を¥3,000、0.25kgの袋を¥1,200。レジでは通常価格かパックを選びます。パックを売ると入数分の在庫が減ります。パックがない場合は空のままにします。パック名は「パック名」画面で管理します (Sell this product as a pack with its own price, e.g. a box of 10 bags at ¥3,000, or a 0.25 kg bag at ¥1,200. At the register staff pick the normal price or the pack; a pack takes its contents out of the stock. Leave everything empty for no pack. Pack names are managed on the Pack Names screen)",
    packName: "パック名 (Pack name)",
    noPack: "— パックなし (No pack) —",
    packContents: "入数（個） (Contents, pieces)",
    packContentsKg: "内容量（kg） (Contents, kg)",
    packPrice: "パック価格（税込） (Pack price, tax included)",
    packBarcode: "パックのバーコード (Pack barcode)",
    packGroupsTitle: "グループ別のパック特別価格 (Pack prices by customer group)",
    lowStock: "在庫僅少の通知数量 (Low-stock alert at)",
    quantity: "初期数量 (Opening quantity)",
    quantityKg: "初期数量 kg (Opening quantity, kg)",
    stock: "現在の在庫 (Current stock)",
    active: "この商品を販売する (Active)",
    byWeight: "計り売り (Sold by weight)",
    byPiece: "個数売り (Sold by piece)",
    infoWeight: "野菜などの量り売り用です。標準価格は税込の1kgあたりの価格（例：¥200/kg）。レジで店員が重さをkgで入力します（例：0.435）。価格＝1kgの価格×重さ。在庫はkgで管理します (For weighed products such as vegetables. The price is per kg, tax included, e.g. ¥200/kg. The cashier types the weight in kg at the register, e.g. 0.435: price = price per kg × weight. Stock is in kg)",
    groupsTitle: "顧客グループ別の特別価格 (Special prices by group)",
    noGroups: "顧客グループはまだありません (No customer groups yet)",
    save: "保存 (Save)",
    add: "商品を追加 (Add product)",
    pending: "保存中… (Saving…)",
    cancel: "キャンセル (Cancel)",
    inactiveRate: "（無効）",
    infoSku: "コードは自動で採番されます（PT-000001、PT-000002…）。変更も可能です。重複できず、小文字は大文字に変換されます (Generated automatically; you can change it. Must be unique; lowercase becomes uppercase)",
    infoBarcode: "任意。1商品につき1つで、重複できません (Optional; one per product, must be unique)",
    infoTax: "価格はすべて税込です。レシートではこの税率で税額を算出します (Prices include tax; tax is extracted at this rate on receipts)",
    infoPrice: "0円より大きい金額。無償提供は販売時の「無償」モードを使用します (Must be above ¥0; free items use the Free mode at sale)",
    infoQuantity: "在庫履歴に「入庫」として記録されます (Recorded as a 'stock in' in the stock history)",
    infoStock: "入庫と在庫調整は在庫画面で行います (Stock in and adjustments are done in the stock screen)",
    openStock: "在庫を管理 (Manage stock) →",
    infoGroups: "空欄の場合は標準価格が適用されます。顧客登録のないゲストは常に標準価格です (Leave empty to use the standard price; guests always pay the standard price)",
    photo: {
      choose: "写真を選択 (Choose photo)",
      change: "変更 (Change)",
      remove: "削除 (Remove)",
      undo: "元に戻す (Undo)",
      empty: "写真なし (No photo)",
      failed: "写真を読み込めません。別の写真をお試しください (Can't read this photo)",
      view: "写真を拡大 (View photo)",
      close: "閉じる (Close)",
    },
  },
} as const;

export function ProductForm({
  lang,
  product,
  options,
  canEditPrices,
  canViewCost,
  canEditCost,
  suggestedSku,
}: {
  lang: Lang;
  product?: ProductFormProduct;
  options: ProductFormOptions;
  canEditPrices: boolean;
  // The cost price field is left out entirely without permission.
  canViewCost: boolean;
  canEditCost: boolean;
  // Pre-filled on a new product; the user may change it.
  suggestedSku?: string;
}) {
  const t = text[lang];
  const [state, formAction] = useActionState(saveProduct, initialFormState);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageRemoved, setImageRemoved] = useState(false);
  // Weighed products change what the price and the stock mean, so the labels follow the switch.
  const [byWeight, setByWeight] = useState(
    () => (state.values.soldByWeight !== undefined ? state.values.soldByWeight === "on" : (product?.soldByWeight ?? false)),
  );

  // The automatic code the server offered. The page may be a cached copy, so a
  // fresh one is fetched on open; the field is only replaced if still untouched.
  const skuRef = useRef<HTMLInputElement>(null);
  const [generatedSku, setGeneratedSku] = useState(suggestedSku ?? "");
  useEffect(() => {
    if (product) return;
    let cancelled = false;
    fetch("/api/products/next-sku", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { sku?: string } | null) => {
        if (cancelled || !data?.sku) return;
        const input = skuRef.current;
        if (input && input.value === (suggestedSku ?? "")) input.value = data.sku;
        setGeneratedSku(data.sku);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [product, suggestedSku]);

  // After an error the server sends back what was typed; remount the fields so
  // they show it (the form is otherwise reset after every submit).
  const fieldsKey = JSON.stringify(state.values);
  const v = (name: string, fallback: string) => state.values[name] ?? fallback;
  const name = (item: { nameTh: string; nameJa: string }) =>
    lang === "th" ? item.nameTh : item.nameJa;

  function submit(formData: FormData) {
    if (imageFile) formData.set("image", imageFile);
    else formData.delete("image");
    if (imageRemoved) formData.set("removeImage", "on");
    // Lets the server pick the next free code if this automatic one gets taken.
    if (!product && generatedSku) formData.set("generatedSku", generatedSku);
    formAction(formData);
  }

  return (
    <form action={submit} className="space-y-5">
      {product ? <input type="hidden" name="id" value={product.id} /> : null}

      <Panel icon="box" title={t.basicsTitle} tone="indigo">
        <div className="grid gap-6 p-5 lg:grid-cols-[10rem_1fr]">
          <ImagePicker
            currentUrl={product?.imageUrl ?? null}
            file={imageFile}
            removed={imageRemoved}
            onFileChange={setImageFile}
            onRemovedChange={setImageRemoved}
            error={state.fieldErrors.image}
            labels={t.photo}
          />

          <div key={fieldsKey} className="grid gap-4 sm:grid-cols-2">
            <TextField
              ref={skuRef}
              name="sku"
              label={t.sku}
              info={t.infoSku}
              defaultValue={v("sku", product?.sku ?? suggestedSku ?? "")}
              error={state.fieldErrors.sku}
              required
              maxLength={40}
              autoCapitalize="characters"
            />
            <TextField
              name="barcode"
              label={t.barcode}
              info={t.infoBarcode}
              inputMode="numeric"
              scanLang={lang}
              defaultValue={v("barcode", product?.barcode ?? "")}
              error={state.fieldErrors.barcode}
              maxLength={32}
            />
            <TextField
              name="nameTh"
              label={t.nameTh}
              defaultValue={v("nameTh", product?.nameTh ?? "")}
              error={state.fieldErrors.nameTh}
              required
              maxLength={200}
            />
            <TextField
              name="nameJa"
              label={t.nameJa}
              defaultValue={v("nameJa", product?.nameJa ?? "")}
              error={state.fieldErrors.nameJa}
              required
              maxLength={200}
            />
            <SelectField
              name="categoryId"
              label={t.category}
              defaultValue={v("categoryId", product?.categoryId ?? "")}
              error={state.fieldErrors.categoryId}
              options={[
                { value: "", label: t.noCategory },
                ...options.categories
                  .filter((c) => c.isActive || c.id === product?.categoryId)
                  .map((c) => ({
                    value: c.id,
                    label: name(c) + (c.isActive ? "" : t.inactiveRate),
                  })),
              ]}
            />
          </div>
        </div>
      </Panel>

      <Panel icon="yen" title={t.pricingTitle} tone="emerald">
        <div key={fieldsKey} className="grid gap-4 p-5 sm:grid-cols-2">
          <SelectField
            name="taxRateId"
            label={t.tax}
            info={t.infoTax}
            required
            defaultValue={v("taxRateId", product?.taxRateId ?? options.defaultTaxRateId)}
            error={state.fieldErrors.taxRateId}
            options={options.taxRates
              .filter((r) => r.isActive || r.id === product?.taxRateId)
              .map((r) => ({
                value: r.id,
                label: `${name(r)}${r.isActive ? "" : t.inactiveRate}`,
              }))}
          />
          <div className="hidden sm:block" />
          <TextField
            name="standardPrice"
            label={byWeight ? t.priceKg : t.price}
            info={t.infoPrice}
            prefix="¥"
            inputMode="numeric"
            defaultValue={v("standardPrice", product ? String(product.standardPrice) : "")}
            error={state.fieldErrors.standardPrice}
            readOnly={!canEditPrices}
            required
          />
          {canViewCost ? (
            <TextField
              name="costPrice"
              label={t.cost}
              info={t.infoCost}
              required
              prefix="¥"
              inputMode="numeric"
              defaultValue={v(
                "costPrice",
                product?.costPrice != null ? String(product.costPrice) : "",
              )}
              error={state.fieldErrors.costPrice}
              readOnly={!canEditCost}
            />
          ) : (
            <div className="hidden sm:block" />
          )}
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3 sm:col-span-2" data-testid="sell-by">
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <Icon name="scale" className="size-4 text-indigo-600" />
              {t.sellBy}
            </p>
            <div className="mt-1">
              <StatusToggle
                name="soldByWeight"
                labels={{ active: t.byWeight, inactive: t.byPiece }}
                info={t.infoWeight}
                onChange={setByWeight}
                defaultChecked={byWeight}
              />
            </div>
            <p className="mt-1.5 text-xs text-slate-600">{byWeight ? t.weightNote : t.pieceNote}</p>
          </div>
        </div>
      </Panel>

      <Panel icon="layers" title={t.stockTitle} tone="sky">
        <div key={fieldsKey} className="grid gap-4 p-5 sm:grid-cols-2">
          {product ? (
            <div>
              <TextField
                name="stockShown"
                label={t.stock}
                info={t.infoStock}
                defaultValue={String(product.stockQuantity)}
                readOnly
                tabIndex={-1}
              />
              <Link
                href={`/products/${product.id}/stock`}
                className="mt-1 inline-block text-xs font-semibold text-accent hover:underline"
              >
                {t.openStock}
              </Link>
            </div>
          ) : (
            <TextField
              name="quantity"
              label={byWeight ? t.quantityKg : t.quantity}
              info={t.infoQuantity}
              inputMode="decimal"
              defaultValue={v("quantity", "0")}
              error={state.fieldErrors.quantity}
            />
          )}
          <TextField
            name="lowStockThreshold"
            label={t.lowStock}
            inputMode="numeric"
            defaultValue={v("lowStockThreshold", product ? String(product.lowStockThreshold) : "0")}
            error={state.fieldErrors.lowStockThreshold}
          />
          <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 sm:col-span-2">
            <CheckboxField
              name="isActive"
              label={t.active}
              defaultChecked={
                state.values.isActive !== undefined
                  ? state.values.isActive === "on"
                  : product
                    ? product.isActive
                    : true
              }
            />
          </div>
        </div>
      </Panel>

      <Panel icon="gift" title={t.packTitle} tone="amber" testId="pack-section" badge={<InfoTip text={t.infoPack} />}>
        <div key={fieldsKey} className="grid gap-4 p-5 pb-0 sm:grid-cols-2 lg:grid-cols-4">
          <SelectField
            name="packNameId"
            label={t.packName}
            defaultValue={v("packNameId", product?.pack?.packNameId ?? "")}
            error={state.fieldErrors.packNameId}
            options={[
              { value: "", label: t.noPack },
              ...options.packNames
                .filter((pack) => pack.isActive || pack.id === product?.pack?.packNameId)
                .map((pack) => ({ value: pack.id, label: name(pack) + (pack.isActive ? "" : t.inactiveRate) })),
            ]}
          />
          <TextField
            name="packContents"
            label={byWeight ? t.packContentsKg : t.packContents}
            inputMode="decimal"
            defaultValue={v("packContents", product?.pack ? String(product.pack.contents) : "")}
            error={state.fieldErrors.packContents}
            readOnly={!canEditPrices}
          />
          <TextField
            name="packPrice"
            label={t.packPrice}
            prefix="¥"
            inputMode="numeric"
            defaultValue={v("packPrice", product?.pack ? String(product.pack.price) : "")}
            error={state.fieldErrors.packPrice}
            readOnly={!canEditPrices}
          />
          <TextField
            name="packBarcode"
            label={t.packBarcode}
            inputMode="numeric"
            scanLang={lang}
            defaultValue={v("packBarcode", product?.pack?.barcode ?? "")}
            error={state.fieldErrors.packBarcode}
            maxLength={32}
            readOnly={!canEditPrices}
          />
        </div>
        {options.groups.length > 0 ? (
          <div className="mx-5 mt-4 border-t border-slate-100 pt-4">
            <p className="mb-2 text-sm font-semibold">{t.packGroupsTitle}</p>
            <div key={fieldsKey} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {options.groups.map((group) => (
                <TextField
                  key={group.id}
                  name={`packGroupPrice:${group.id}`}
                  label={group.name}
                  prefix="¥"
                  inputMode="numeric"
                  placeholder={canEditPrices ? "—" : undefined}
                  defaultValue={v(
                    `packGroupPrice:${group.id}`,
                    product?.pack?.groupPrices[group.id] !== undefined ? String(product.pack.groupPrices[group.id]) : "",
                  )}
                  error={state.fieldErrors[`packGroupPrice:${group.id}`]}
                  readOnly={!canEditPrices}
                />
              ))}
            </div>
          </div>
        ) : null}
      <div className="h-5" />
      </Panel>

      <Panel icon="users" title={t.groupsTitle} tone="slate" badge={<InfoTip text={t.infoGroups} />}>
        <div className="p-5">
          {options.groups.length === 0 ? (
            <p className="text-sm text-slate-500">{t.noGroups}</p>
          ) : (
            <div key={fieldsKey} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {options.groups.map((group) => (
                <TextField
                  key={group.id}
                  name={`groupPrice:${group.id}`}
                  label={group.name}
                  prefix="¥"
                  inputMode="numeric"
                  placeholder={canEditPrices ? "—" : undefined}
                  defaultValue={v(
                    `groupPrice:${group.id}`,
                    product?.groupPrices[group.id] !== undefined
                      ? String(product.groupPrices[group.id])
                      : "",
                  )}
                  error={state.fieldErrors[`groupPrice:${group.id}`]}
                  readOnly={!canEditPrices}
                />
              ))}
            </div>
          )}
        </div>
      </Panel>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant={product ? "primary" : "success"} pendingLabel={t.pending}>
          {product ? t.save : t.add}
        </SubmitButton>
        <Link href="/products" className={buttonClasses("neutral")}>
          {t.cancel}
        </Link>
        <FormStatus state={state} />
      </div>
    </form>
  );
}
