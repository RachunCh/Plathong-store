"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { InfoTip } from "@/components/info-tip";
import { buttonClasses } from "@/components/pill-button";
import { Highlight, SearchCombobox } from "@/components/search-combobox";
import { Icon, Panel, SubGroup } from "@/components/panel";
import type { Lang } from "@/lib/language";
import { isWeightSum, parseQuantity, parseWeight } from "@/lib/quantity";
import { FREE_REASONS, type FreeReasonCode } from "@/server/sales/free";
import { lineKey } from "@/server/sales/lines";
import { REDUCED_TAX_RATE } from "@/server/sales/calc";
import { type CheckoutResponse, checkoutSale, customerDeliveryDetails, quoteCart } from "@/server/sales/actions";
import { saveOrderEdit } from "@/server/sales/edit-actions";
import Link from "next/link";
import { CARRIERS, CARRIER_NAMES, type Carrier, FEE_NAMES, type FeeCode, MAX_PARCELS, type ParcelKind, type RecipientField, cleanRecipient, parcelHasExtraFee, recipientProblems } from "@/server/sales/delivery";
import type { Quote, QuoteLine, QuoteProblem, QuoteSet } from "@/server/sales/quote";
import type { SetSuggestion } from "@/server/sets/service";

// Matches what /api/products/suggest-sale returns: a product, or one of its packs (own id).
type ProductSuggestion = {
  kind?: undefined;
  id: string;
  productId: string;
  packId: string | null;
  packNameTh: string | null;
  packNameJa: string | null;
  packContents: number | null;
  packInKg: boolean;
  sku: string;
  nameTh: string;
  nameJa: string;
  barcode: string | null;
  standardPrice: number;
  stockQuantity: number;
  soldByWeight: boolean;
  imageUrl: string | null;
};

// The search finds products, packs and sets (a set by its name).
type Suggestion = ProductSuggestion | SetSuggestion;

type CustomerSuggestion = { id: string; name: string; phone: string | null; groupName: string };

// The cart as the register keeps it: only which product and how many. Prices, tax and
// totals always come from the server.
export type CartLine = {
  productId: string;
  // Set when the line is a pack (Box of 10): the quantity then counts packs.
  packId: string | null;
  packNameTh: string | null;
  packNameJa: string | null;
  packContents: number | null;
  // The pack's contents are in kg (the product is sold by weight).
  packInKg: boolean;
  // Given away free (¥0): only with the sale.free permission.
  free: boolean;
  sku: string;
  nameTh: string;
  nameJa: string;
  soldByWeight: boolean;
  // The list price, shown only until the server has priced the line (a group price may differ).
  listPrice: number;
  // How many of this line can be sold at most (packs for a pack line), from the stock when it was added.
  stock: number;
  qty: string;
};

// A set in the cart: which set and how many; its prices come from the server. `items` is what one set holds,
// shown until the server has priced it.
export type CartSet = {
  setId: string;
  nameTh: string;
  nameJa: string;
  qty: string;
  // How many sets the stock allowed when it was added.
  available: number;
  items: { sku: string; nameTh: string; nameJa: string; quantity: number; price: number }[];
};

const lineId = (line: { productId: string; packId: string | null; free?: boolean }) => lineKey(line.productId, line.packId, line.free === true);
const packLabel = (lang: Lang, pack: { packNameTh: string | null; packNameJa: string | null; packContents: number | null; packInKg: boolean }) =>
  `${lang === "th" ? pack.packNameTh : pack.packNameJa} (${pack.packContents}${pack.packInKg ? " kg" : ""})`;

const text = {
  th: {
    searchLabel: "สแกนบาร์โค้ดหรือค้นหาสินค้า (Scan or search a product)",
    searchPlaceholder: "สแกน หรือพิมพ์ชื่อ SKU บาร์โค้ด แล้วกด Enter (Scan, or type a name, SKU or barcode and press Enter)",
    searchInfo: "เครื่องสแกนบาร์โค้ดจะพิมพ์รหัสลงช่องนี้แล้วกด Enter เอง สินค้าจะเข้าตะกร้า ถ้าสแกนซ้ำจะเพิ่มทีละ 1 สินค้าที่ขายตามน้ำหนักจะรอให้ใส่น้ำหนักเป็นกก. (A barcode scanner types the code here and presses Enter by itself. The product goes into the cart; scanning again adds one more. A product sold by weight waits for its weight in kg instead)",
    empty: "ไม่พบสินค้า (No products found)",
    searching: "กำลังค้นหา… (Searching…)",
    stock: "สต็อก (Stock)",
    out: "หมด (Out)",
    notFound: "ไม่พบสินค้านี้ (No product found for that code)",
    several: "มีสินค้าที่ตรงหลายรายการ กรุณาเลือกจากรายการ (Several products match; choose one from the list)",
    outOfStock: (sku: string) => `${sku} หมดสต็อก ขายไม่ได้ (is out of stock and can't be sold)`,
    noMore: (sku: string, n: number) => `${sku} มีเหลือ ${n} เท่านั้น (only ${n} left)`,
    setTag: "เซ็ต (Set)",
    setOutOfStock: (name: string) => `เซ็ต ${name} สต็อกไม่พอ ขายไม่ได้ (set ${name} is out of stock)`,
    setNoMore: (name: string, n: number) => `เซ็ต ${name} ขายได้อีก ${n} เซ็ตเท่านั้น (only ${n} sets left)`,
    setHolds: "ในเซ็ต (In the set)",
    setProblems: {
      set_not_found: "เซ็ตนี้ถูกลบแล้ว เอาออกจากตะกร้า (This set was removed; remove it from the cart)",
      set_inactive: "เซ็ตนี้ปิดขายแล้ว เอาออกจากตะกร้า (This set is no longer for sale; remove it)",
      set_unavailable: "สินค้าในเซ็ตถูกปิดขายหรือเปลี่ยนเป็นสินค้าชั่งน้ำหนัก เอาเซ็ตออก (A product in the set is no longer for sale; remove the set)",
      invalid_quantity: "จำนวนไม่ถูกต้อง (Invalid quantity)",
      out_of_stock: "สต็อกสินค้าในเซ็ตไม่พอ (Not enough stock for this set)",
    },
    cart: "ตะกร้า (Cart)",
    cartEmpty: "ยังไม่มีสินค้า สแกนหรือค้นหาเพื่อเพิ่ม (Nothing yet; scan or search to add)",
    remove: "เอาออก (Remove)",
    qty: "จำนวน (Quantity)",
    plus: "เพิ่ม (More)",
    minus: "ลด (Less)",
    customer: "ลูกค้า (Customer)",
    guest: "ลูกค้าทั่วไป ไม่ระบุ (Walk-in guest)",
    customerSearch: "ค้นหาลูกค้า เบอร์โทรหรือชื่อ (Find a customer by phone or name)",
    customerPlaceholder: "พิมพ์เบอร์โทรหรือชื่อ (Type a phone or name)",
    customerEmpty: "ไม่พบลูกค้า (No customers found)",
    clearCustomer: "ไม่ระบุลูกค้า (Clear customer)",
    discount: "ส่วนลด (Discount)",
    discountNone: "ไม่มี (None)",
    discountAmount: "เยน (¥)",
    discountPercent: "เปอร์เซ็นต์ (%)",
    discountValue: "จำนวนส่วนลด (Discount value)",
    discountOnRate: (rate: number) => `ภาษี ${rate}% (Tax ${rate}%)`,
    discountBase: (amount: string) => `ยอดที่ลดได้ ${amount} (Can be discounted ${amount})`,
    discountNothing: "ยังไม่มีรายการในอัตรานี้ (Nothing at this rate yet)",
    discountReason: "เหตุผลที่ให้ส่วนลด (Why a discount is given)",
    discountReasonHint: "จำเป็นต้องระบุ (Required)",
    discountLegacy: (amount: string) => `ออเดอร์นี้เคยมีส่วนลด ${amount} ทั้งใบ ซึ่งแยกตามอัตราภาษีไม่ได้ ถ้าจะให้ส่วนลดต่อ กรุณาใส่ใหม่ตามอัตราภาษี (This order had a ${amount} discount on the whole receipt; it can't be split by tax rate. Enter it again per rate to keep it)`,
    subtotal: "รวม (Subtotal)",
    discountLine: "ส่วนลด (Discount)",
    taxBase: "ยอดก่อนภาษี (Before tax)",
    tax: "ภาษี (Tax)",
    printNoteTitle: "หมายเหตุถึงลูกค้า (Note for the customer)",
    printNoteInfo: "ไม่บังคับ ข้อความนี้จะพิมพ์บนใบส่งสินค้า A4 ด้านซ้ายของยอดรวม (Optional. Printed on the A4 delivery note, left of the totals)",
    printNotePlaceholder: "เช่น ฝากของถึงคุณ… (Optional note, printed on the A4 delivery note)",
    summary: "สรุปยอด (Summary)",
    total: "ยอดที่ต้องชำระ (Total)",
    payment: "การชำระเงิน (Payment)",
    cash: "เงินสด (Cash)",
    transfer: "โอนเงิน (Bank transfer)",
    received: "รับเงินมา (Cash received)",
    exact: "พอดี (Exact)",
    change: "เงินทอน (Change)",
    short: "เงินไม่พอ (Not enough)",
    pay: "ชำระเงิน (Pay)",
    paying: "กำลังบันทึก… (Saving…)",
    updating: "กำลังคำนวณ… (Calculating…)",
    reducedNote: "※ = ภาษีลดหย่อน 8% (reduced rate 8%)",
    done: "ขายเรียบร้อย (Sale complete)",
    receipt: "ใบเสร็จ / พิมพ์ (Receipt / Print)",
    deliveryNote: "ใบส่งของ A4 (Delivery note)",
    cancelSale: "ยกเลิกรายการนี้ (Cancel this sale)",
    receiptNo: "เลขที่ใบเสร็จ (Receipt no.)",
    newSale: "ขายรายการใหม่ (New sale)",
    changeGiven: "เงินทอน (Change)",
    invalidQty: "จำนวนไม่ถูกต้อง (Invalid quantity)",
    invalidDiscount: "ส่วนลดไม่ถูกต้อง (Invalid discount)",
    problems: {
      product_not_found: "ไม่พบสินค้านี้แล้ว (No longer exists)",
      product_inactive: "ปิดขายแล้ว (No longer for sale)",
      pack_not_found: "แพ็คนี้ถูกเปลี่ยนหรือลบแล้ว เอาออกแล้วเพิ่มใหม่ (This pack was changed or removed; remove it and add it again)",
      invalid_quantity: "จำนวนไม่ถูกต้อง (Invalid quantity)",
      whole_quantity_only: "ต้องเป็นจำนวนเต็ม (Whole number only)",
      out_of_stock: (n: number) => `สต็อกไม่พอ เหลือ ${n} (Only ${n} left)`,
    },
    customerProblems: {
      customer_not_found: "ไม่พบลูกค้า (Customer not found)",
      customer_inactive: "ลูกค้าถูกปิดใช้งาน (Customer is inactive)",
    },
    discountProblems: {
      invalid_discount: "ส่วนลดไม่ถูกต้อง (Invalid discount)",
      discount_too_large: "ส่วนลดมากกว่ายอดสินค้าของอัตราภาษีนั้น (A discount is more than the products of its tax rate)",
    },
    errorTitle: "ยังไม่ได้บันทึกการขาย (The sale was not saved)",
    groupPrice: "ราคากลุ่ม (Group price)",
    perUnit: "ราคาต่อหน่วย (per unit)",
    perKg: "ต่อกก. (per kg)",
    perPack: "ต่อแพ็ค (per pack)",
    bundle: (packs: number, label: string, price: string, rest: number, unit: string) =>
      `ใช้ราคาแพ็คอัตโนมัติ: ${packs} × ${label} ${price}${rest > 0 ? ` + ${rest} × ${unit}` : ""} (Pack price applied automatically)`,
    editTitle: (no: string) => `แก้ไขออเดอร์ COD เลขที่ ${no} (Editing COD order ${no})`,
    editInfo: "ราคาทุกรายการจะคำนวณใหม่ตามราคาปัจจุบัน ลูกค้าและที่อยู่จัดส่งเป็นของเดิม ระบบเก็บฉบับก่อนแก้ไขไว้ และคืน/ตัดสต็อกตามส่วนต่าง (Every line is priced again at today's prices. The customer and the delivery stay as they were. The version before is kept, and the stock moves only by the difference)",
    editBack: "ยกเลิกการแก้ไข (Discard changes)",
    saveChanges: "บันทึกการแก้ไข (Save changes)",
    savingChanges: "กำลังบันทึก… (Saving…)",
    savedTitle: "บันทึกการแก้ไขแล้ว (Changes saved)",
    viewOrder: "ดูออเดอร์ (View order)",
    newTotal: "ยอดที่ต้องเก็บ (To collect)",
    fixedDelivery: "ข้อมูลการจัดส่งเป็นของเดิม แก้ไม่ได้ที่นี่ (The delivery details stay as they were)",
    freeButton: "ฟรี (Free)",
    freeTag: "ฟรี ¥0 (Free)",
    freeTitle: "ของแถม / ให้ฟรี (Free items)",
    freeInfo: "รายการที่กดฟรีจะคิดเงิน 0 เยน แต่ยังตัดสต็อกและมีใบเสร็จตามปกติ ต้องระบุเหตุผลและหมายเหตุ (Lines marked free cost ¥0 but still come off the stock and appear on the receipt. A reason and a note are required)",
    freeReason: "เหตุผล (Reason)",
    freeNote: "หมายเหตุ ต้องระบุ (Note, required)",
    freeReasons: { gift: "ของแถม (Gift)", manufacturer: "เพื่อนำไปผลิต (For the manufacturer)", other: "อื่น ๆ (Other)" },
    enterWeight: "ใส่น้ำหนักที่ชั่งได้ (Enter the weight)",
    weightHint: "ชั่งแล้วพิมพ์น้ำหนักเป็นกก. เช่น 0.435 หรือรวมหลายถุงด้วย + เช่น 0.435+0.52 แล้วกด Enter (Type the weight in kg, e.g. 0.435, or add bags with +, e.g. 0.435+0.52, then press Enter)",
    weightTotal: "รวม (Total)",
    fulfillment: "การรับสินค้า (Fulfilment)",
    pickup: "รับที่ร้าน (Store pickup)",
    delivery: "จัดส่งถึงบ้าน (Home delivery)",
    deliveryTitle: "ข้อมูลการจัดส่ง (Delivery details)",
    recipientName: "ชื่อผู้รับ (Recipient name)",
    recipientPhone: "เบอร์โทรผู้รับ ไม่บังคับ (Recipient phone, optional)",
    postalCode: "รหัสไปรษณีย์ (Postal code)",
    address: "ที่อยู่ (Address)",
    carrier: "บริษัทขนส่ง (Carrier)",
    fees: "ค่าบริการจัดส่ง ราคารวมภาษี 10% (Delivery charges, 10% tax included)",
    parcels: "กล่องที่จะจัดส่ง ราคารวมภาษี 10% (Parcels, 10% tax included)",
    parcelCount: "จำนวนกล่อง สูงสุด 20 (Number of parcels, up to 20)",
    parcelCountBad: "ใส่จำนวนเต็ม 1-20 (Enter a whole number from 1 to 20)",
    parcelN: (n: number) => `กล่องที่ ${n} (Parcel ${n})`,
    parcelDeliveryFee: "ค่าส่ง (Delivery fee)",
    parcelType: "ประเภท (Type)",
    parcelExtraFee: "ค่าบริการเพิ่ม (Additional fee)",
    parcelNoExtra: "ไม่มี (None)",
    parcelKinds: { freeze: "แช่แข็ง (Freeze)", cool: "แช่เย็น (Cool)", normal: "ทั่วไป (Normal)" },
    parcelLegacy: "ออเดอร์นี้เคยมีค่าส่งและค่าแช่เย็นแยกกัน ระบบรวมเป็น 1 กล่องให้ กรุณาตรวจสอบจำนวนกล่องและค่าบริการ (This order had separate shipping and cool charges; they were turned into one parcel. Check the parcels and fees)",
    codTransfer: "เก็บเงินปลายทาง (Cash on delivery)",
    codNote: "ผู้ขนส่งเก็บเงินจากลูกค้าตอนส่งของ ไม่รับเงินที่ร้าน (The carrier collects the money on delivery; nothing is taken here)",
    toCollect: "เก็บเงินปลายทาง (To collect on delivery)",
    deliveryIncomplete: "กรอกชื่อ รหัสไปรษณีย์ 7 หลัก และที่อยู่ให้ครบ เบอร์โทรไม่บังคับ (Fill in name, a 7-digit postal code and the address; the phone is optional)",
    blocked: "ยังชำระเงินไม่ได้ เพราะ (Can't pay yet because):",
    blocks: {
      cart: "ยังไม่มีสินค้าในตะกร้า (The cart is empty)",
      weight: "ยังไม่ได้ใส่น้ำหนักของสินค้าที่ชั่งขาย (A weighed product still needs its weight)",
      quantity: "มีจำนวนที่ไม่ถูกต้อง (A quantity is not valid)",
      items: "มีรายการที่มีปัญหา ดูข้อความสีแดงในตะกร้า (Something in the cart has a problem; see the red messages)",
      recipient: (fields: string) => `ข้อมูลผู้รับยังไม่ครบ: ${fields} (The recipient is incomplete: ${fields})`,
      fee: "ค่าบริการจัดส่งไม่ถูกต้อง (A delivery charge is not valid)",
      parcelCount: "ยังไม่ได้ระบุจำนวนกล่อง 1-20 (Enter the number of parcels, 1 to 20)",
      parcelFees: "ใส่ค่าส่งของทุกกล่อง และค่าบริการเพิ่มของกล่องแช่เย็น/แช่แข็ง (Fill in the delivery fee of every parcel, and the additional fee of cool and freeze parcels)",
      discount: "ส่วนลดไม่ถูกต้อง (The discount is not valid)",
      discountNote: "ต้องระบุเหตุผลที่ให้ส่วนลด (A reason is needed for the discount)",
      free: "ต้องระบุเหตุผลที่ให้ฟรี (A reason is needed for the free items)",
      cash: "เงินที่รับยังไม่พอ (The cash received is not enough)",
    },
    recipientFields: {
      name: "ชื่อ (name)",
      phone: "เบอร์โทร (phone)",
      postalCode: "รหัสไปรษณีย์ 7 หลัก (7-digit postal code)",
      address: "ที่อยู่ (address)",
    },
    invalidFee: "ค่าบริการไม่ถูกต้อง (Invalid charge)",
    deliveryOrder: "ออเดอร์จัดส่ง (Delivery order)",
    shipTo: "จัดส่งถึง (Ship to)",
  },
  ja: {
    searchLabel: "バーコードをスキャン／商品を検索 (Scan or search a product)",
    searchPlaceholder: "スキャン、または名前・SKU・バーコードを入力してEnter (Scan, or type a name, SKU or barcode and press Enter)",
    searchInfo: "バーコードスキャナーはこの欄にコードを入力し、自動でEnterを押します。商品がカートに入り、もう一度スキャンすると1つずつ増えます。計り売りの商品は、kgで重さを入力するまで待ちます (A barcode scanner types the code here and presses Enter by itself. The product goes into the cart; scanning again adds one more. A product sold by weight waits for its weight in kg instead)",
    empty: "商品が見つかりません (No products found)",
    searching: "検索中… (Searching…)",
    stock: "在庫 (Stock)",
    out: "なし (Out)",
    notFound: "該当する商品がありません (No product found for that code)",
    several: "複数の商品が一致します。一覧から選んでください (Several products match; choose one from the list)",
    outOfStock: (sku: string) => `${sku} は在庫がなく販売できません (is out of stock and can't be sold)`,
    noMore: (sku: string, n: number) => `${sku} は残り${n}です (only ${n} left)`,
    setTag: "セット (Set)",
    setOutOfStock: (name: string) => `セット ${name} は在庫が足りず販売できません (set ${name} is out of stock)`,
    setNoMore: (name: string, n: number) => `セット ${name} は残り${n}セットです (only ${n} sets left)`,
    setHolds: "セット内容 (In the set)",
    setProblems: {
      set_not_found: "このセットは削除されました。カートから外してください (This set was removed; remove it from the cart)",
      set_inactive: "このセットは販売停止中です。カートから外してください (This set is no longer for sale; remove it)",
      set_unavailable: "セット内の商品が販売停止または計り売りになりました。セットを外してください (A product in the set is no longer for sale; remove the set)",
      invalid_quantity: "数量が正しくありません (Invalid quantity)",
      out_of_stock: "セット内の商品の在庫が足りません (Not enough stock for this set)",
    },
    cart: "カート (Cart)",
    cartEmpty: "商品がありません。スキャンまたは検索して追加 (Nothing yet; scan or search to add)",
    remove: "削除 (Remove)",
    qty: "数量 (Quantity)",
    plus: "増やす (More)",
    minus: "減らす (Less)",
    customer: "顧客 (Customer)",
    guest: "一般のお客様（登録なし） (Walk-in guest)",
    customerSearch: "電話番号または名前で顧客を検索 (Find a customer by phone or name)",
    customerPlaceholder: "電話番号または名前を入力 (Type a phone or name)",
    customerEmpty: "顧客が見つかりません (No customers found)",
    clearCustomer: "顧客を外す (Clear customer)",
    discount: "割引 (Discount)",
    discountNone: "なし (None)",
    discountAmount: "円 (¥)",
    discountPercent: "割合 (%)",
    discountValue: "割引の値 (Discount value)",
    discountOnRate: (rate: number) => `税率${rate}% (Tax ${rate}%)`,
    discountBase: (amount: string) => `割引対象 ${amount} (Can be discounted ${amount})`,
    discountNothing: "この税率の対象はまだありません (Nothing at this rate yet)",
    discountReason: "割引の理由 (Why a discount is given)",
    discountReasonHint: "必須 (Required)",
    discountLegacy: (amount: string) => `この注文には会計全体で${amount}の割引がありました。税率ごとに分けられないため、続ける場合は税率ごとに入力し直してください (This order had a ${amount} discount on the whole receipt; it can't be split by tax rate. Enter it again per rate to keep it)`,
    subtotal: "小計 (Subtotal)",
    discountLine: "割引 (Discount)",
    taxBase: "税抜金額 (Before tax)",
    tax: "消費税 (Tax)",
    printNoteTitle: "お客様へのメモ (Note for the customer)",
    printNoteInfo: "任意。A4納品書の合計の左側に印刷されます (Optional. Printed on the A4 delivery note, left of the totals)",
    printNotePlaceholder: "例：○○様へのメッセージ… (Optional note, printed on the A4 delivery note)",
    summary: "お会計 (Summary)",
    total: "お支払い合計 (Total)",
    payment: "支払方法 (Payment)",
    cash: "現金 (Cash)",
    transfer: "銀行振込 (Bank transfer)",
    received: "お預かり (Cash received)",
    exact: "ちょうど (Exact)",
    change: "お釣り (Change)",
    short: "不足 (Not enough)",
    pay: "会計する (Pay)",
    paying: "保存中… (Saving…)",
    updating: "計算中… (Calculating…)",
    reducedNote: "※ = 軽減税率 8% 対象 (reduced rate 8%)",
    done: "販売が完了しました (Sale complete)",
    receipt: "レシート・印刷 (Receipt / Print)",
    deliveryNote: "納品書 A4 (Delivery note)",
    cancelSale: "この販売を取り消す (Cancel this sale)",
    receiptNo: "レシート番号 (Receipt no.)",
    newSale: "新しい販売 (New sale)",
    changeGiven: "お釣り (Change)",
    invalidQty: "数量が正しくありません (Invalid quantity)",
    invalidDiscount: "割引が正しくありません (Invalid discount)",
    problems: {
      product_not_found: "この商品は存在しません (No longer exists)",
      product_inactive: "販売停止中です (No longer for sale)",
      pack_not_found: "このパックは変更または削除されました。外してもう一度追加してください (This pack was changed or removed; remove it and add it again)",
      invalid_quantity: "数量が正しくありません (Invalid quantity)",
      whole_quantity_only: "整数のみ (Whole number only)",
      out_of_stock: (n: number) => `在庫不足・残り${n} (Only ${n} left)`,
    },
    customerProblems: {
      customer_not_found: "顧客が見つかりません (Customer not found)",
      customer_inactive: "顧客は無効です (Customer is inactive)",
    },
    discountProblems: {
      invalid_discount: "割引が正しくありません (Invalid discount)",
      discount_too_large: "割引額がその税率の商品の合計を超えています (A discount is more than the products of its tax rate)",
    },
    errorTitle: "販売を保存できませんでした (The sale was not saved)",
    groupPrice: "グループ価格 (Group price)",
    perUnit: "単価 (per unit)",
    perKg: "/kg (per kg)",
    perPack: "パック単価 (per pack)",
    bundle: (packs: number, label: string, price: string, rest: number, unit: string) =>
      `パック価格を自動適用: ${packs} × ${label} ${price}${rest > 0 ? ` + ${rest} × ${unit}` : ""} (Pack price applied automatically)`,
    editTitle: (no: string) => `代引き注文 ${no} の変更 (Editing COD order ${no})`,
    editInfo: "すべての明細は現在の価格で再計算されます。顧客と配送先は変更されません。変更前の内容は保存され、在庫は差分だけ動きます (Every line is priced again at today's prices. The customer and the delivery stay as they were. The version before is kept, and the stock moves only by the difference)",
    editBack: "変更を破棄 (Discard changes)",
    saveChanges: "変更を保存 (Save changes)",
    savingChanges: "保存中… (Saving…)",
    savedTitle: "変更を保存しました (Changes saved)",
    viewOrder: "注文を見る (View order)",
    newTotal: "代引き請求額 (To collect)",
    fixedDelivery: "配送先はここでは変更できません (The delivery details stay as they were)",
    freeButton: "無償 (Free)",
    freeTag: "無償 ¥0 (Free)",
    freeTitle: "無償提供 (Free items)",
    freeInfo: "無償にした明細は0円になりますが、在庫は減り、レシートにも載ります。理由とメモが必要です (Lines marked free cost ¥0 but still come off the stock and appear on the receipt. A reason and a note are required)",
    freeReason: "理由 (Reason)",
    freeNote: "メモ・必須 (Note, required)",
    freeReasons: { gift: "景品・ギフト (Gift)", manufacturer: "メーカー提供 (For the manufacturer)", other: "その他 (Other)" },
    enterWeight: "量った重さを入力 (Enter the weight)",
    weightHint: "量った重さをkgで入力します（例：0.435）。複数の袋は + で合計できます（例：0.435+0.52）。入力後に Enter (Type the weight in kg, e.g. 0.435, or add bags with +, e.g. 0.435+0.52, then press Enter)",
    weightTotal: "合計 (Total)",
    fulfillment: "受取方法 (Fulfilment)",
    pickup: "店舗受取 (Store pickup)",
    delivery: "自宅配送 (Home delivery)",
    deliveryTitle: "配送先 (Delivery details)",
    recipientName: "受取人名 (Recipient name)",
    recipientPhone: "受取人の電話番号（任意） (Recipient phone, optional)",
    postalCode: "郵便番号 (Postal code)",
    address: "住所 (Address)",
    carrier: "配送業者 (Carrier)",
    fees: "配送料金（10%税込） (Delivery charges, 10% tax included)",
    parcels: "発送する荷物（10%税込） (Parcels, 10% tax included)",
    parcelCount: "荷物の個数・20個まで (Number of parcels, up to 20)",
    parcelCountBad: "1〜20の整数を入力してください (Enter a whole number from 1 to 20)",
    parcelN: (n: number) => `荷物${n} (Parcel ${n})`,
    parcelDeliveryFee: "送料 (Delivery fee)",
    parcelType: "種類 (Type)",
    parcelExtraFee: "追加料金 (Additional fee)",
    parcelNoExtra: "なし (None)",
    parcelKinds: { freeze: "冷凍 (Freeze)", cool: "冷蔵 (Cool)", normal: "常温 (Normal)" },
    parcelLegacy: "この注文には送料とクール料金が別々にありました。1個の荷物にまとめました。個数と料金を確認してください (This order had separate shipping and cool charges; they were turned into one parcel. Check the parcels and fees)",
    codTransfer: "代金引換 (Cash on delivery)",
    codNote: "配送業者が配達時に代金を受け取ります。店頭では受け取りません (The carrier collects the money on delivery; nothing is taken here)",
    toCollect: "代引き請求額 (To collect on delivery)",
    deliveryIncomplete: "氏名、7桁の郵便番号、住所を入力してください。電話番号は任意です (Fill in name, a 7-digit postal code and the address; the phone is optional)",
    blocked: "まだ会計できません。理由 (Can't pay yet because):",
    blocks: {
      cart: "カートに商品がありません (The cart is empty)",
      weight: "計り売り商品の重さが未入力です (A weighed product still needs its weight)",
      quantity: "数量が正しくありません (A quantity is not valid)",
      items: "問題のある商品があります。カートの赤いメッセージを確認してください (Something in the cart has a problem; see the red messages)",
      recipient: (fields: string) => `お届け先の入力が不足しています：${fields} (The recipient is incomplete: ${fields})`,
      fee: "配送料金が正しくありません (A delivery charge is not valid)",
      parcelCount: "荷物の個数（1〜20）を入力してください (Enter the number of parcels, 1 to 20)",
      parcelFees: "すべての荷物の送料と、冷蔵・冷凍の追加料金を入力してください (Fill in the delivery fee of every parcel, and the additional fee of cool and freeze parcels)",
      discount: "割引が正しくありません (The discount is not valid)",
      discountNote: "割引の理由を入力してください (A reason is needed for the discount)",
      free: "無償の理由を入力してください (A reason is needed for the free items)",
      cash: "お預りが不足しています (The cash received is not enough)",
    },
    recipientFields: {
      name: "氏名 (name)",
      phone: "電話番号 (phone)",
      postalCode: "7桁の郵便番号 (7-digit postal code)",
      address: "住所 (address)",
    },
    invalidFee: "料金が正しくありません (Invalid charge)",
    deliveryOrder: "配送注文 (Delivery order)",
    shipTo: "配送先 (Ship to)",
  },
} as const;

const yen = (value: number) => `¥${value.toLocaleString("ja-JP")}`;

// A weight line takes "0.435" or a sum "0.435+0.52" (two bags); other lines whole pieces.
const quantityOf = (line: { soldByWeight: boolean; qty: string }) =>
  line.soldByWeight ? parseWeight(line.qty) : parseQuantity(line.qty);

const parseWhole = (value: string): number | null => {
  const normalized = value.normalize("NFKC").replace(/[,\s]/g, "");
  return /^\d{1,9}$/.test(normalized) ? Number(normalized) : null;
};

type DiscountKind = "none" | "amount" | "percent";

// What is sent to the server for the discounts that were typed (`givenKey` is their JSON): one entry per tax rate.
const discountOf = (givenKey: string) => {
  const given = JSON.parse(givenKey) as { rate: number; type: "amount" | "percent"; value: number }[];
  return given.length > 0 ? ({ type: "rates", rates: given } as const) : ({ type: "none" } as const);
};

// Set when the register is used to change the items of an order that was already made (a cash-on-delivery
// order that has not shipped): the order, its customer and delivery stay as they are, and the cart starts
// with the order's lines.
export type EditOrder = {
  saleId: string;
  receiptNumber: string;
  // How many times the order was changed already: the editor starts fresh for each, so it never shows a
  // page of an earlier visit (such as "Changes saved").
  revision: number;
  customer: { id: string; name: string; phone: string | null; groupName: string } | null;
  recipient: { name: string; phone: string; postalCode: string; address: string };
  carrier: Carrier;
  lines: CartLine[];
  sets: CartSet[];
  // What was typed for each tax rate ("8", "10"), and why. An older order had one discount on the whole
  // receipt: it can't be split by rate, so `legacyDiscount` (yen) is only told to the person editing.
  discounts: Record<string, { kind: DiscountKind; text: string }>;
  discountNote: string;
  printNote: string;
  legacyDiscount: number;
  fees: Record<FeeCode, string>;
  // The parcels as typed (fees as text); `legacyParcel` = an older order's shipping and cool charges turned into one.
  parcels: { kind: ParcelKind; delivery: string; extra: string }[];
  legacyParcel: boolean;
  free: { reason: FreeReasonCode; note: string };
};

const segmentGroup = "flex w-full gap-1 rounded-xl bg-slate-100 p-1";
const segmentButton = (active: boolean) =>
  `flex min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-center text-sm font-semibold leading-tight transition disabled:cursor-not-allowed disabled:opacity-40 ${active ? "bg-white text-indigo-700 shadow ring-1 ring-indigo-200" : "text-slate-500 hover:text-ink"}`;

export function Register({ lang, discountRates, canPickCustomer, canCancel, canGiveFree, edit }: { lang: Lang; discountRates: number[]; canPickCustomer: boolean; canCancel: boolean; canGiveFree: boolean; edit?: EditOrder }) {
  const t = text[lang];
  const [lines, setLines] = useState<CartLine[]>(edit?.lines ?? []);
  // The cart as of this very moment. A scanner can send the next code before React has
  // drawn the last one, so changes are read from and written to here first.
  const linesRef = useRef<CartLine[]>(edit?.lines ?? []);
  const commit = (next: CartLine[]) => {
    linesRef.current = next;
    setLines(next);
  };
  // The sets in the cart, kept the same way.
  const [cartSets, setCartSets] = useState<CartSet[]>(edit?.sets ?? []);
  const setsRef = useRef<CartSet[]>(edit?.sets ?? []);
  const commitSets = (next: CartSet[]) => {
    setsRef.current = next;
    setCartSets(next);
  };
  const [customer, setCustomer] = useState<CustomerSuggestion | null>(edit?.customer ?? null);
  // One discount box per tax rate in the cart, keyed by the rate ("8", "10"); and the reason for them.
  const [rateDiscounts, setRateDiscounts] = useState<Record<string, { kind: DiscountKind; text: string }>>(edit?.discounts ?? {});
  const [discountNote, setDiscountNote] = useState(edit?.discountNote ?? "");
  // The cashier's note for the customer, printed on the A4 delivery note (optional).
  const [printNote, setPrintNote] = useState(edit?.printNote ?? "");
  const [method, setMethod] = useState<"cash" | "bank_transfer" | "cod">(edit ? "cod" : "cash");
  const [fulfillment, setFulfillment] = useState<"pickup" | "delivery">(edit ? "delivery" : "pickup");
  const [recipient, setRecipient] = useState(edit?.recipient ?? { name: "", phone: "", postalCode: "", address: "" });
  const [carrier, setCarrier] = useState<Carrier>(edit?.carrier ?? "yamato");
  const [feeTexts, setFeeTexts] = useState<Record<FeeCode, string>>(edit?.fees ?? { shipping: "", cool: "", cod: "" });
  // How many parcels (as typed) and each parcel's type and fees. Rows are kept when the number goes down and
  // comes back up, but only the first `parcelCount` are used.
  const [parcelCountText, setParcelCountText] = useState(edit && edit.parcels.length > 0 ? String(edit.parcels.length) : "");
  const [parcelRows, setParcelRows] = useState<{ kind: ParcelKind; delivery: string; extra: string }[]>(edit?.parcels ?? []);
  const [cashText, setCashText] = useState("");
  const [freeReason, setFreeReason] = useState<FreeReasonCode>(edit?.free.reason ?? "gift");
  const [freeNote, setFreeNote] = useState(edit?.free.note ?? "");
  const [notice, setNotice] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [paying, setPaying] = useState(false);
  const [failure, setFailure] = useState<Extract<CheckoutResponse, { status: "error" }> | null>(null);
  const [done, setDone] = useState<Extract<CheckoutResponse, { status: "ok" }> | null>(null);
  // Set when a change to an order was saved: the screen says so and offers the order, instead of waiting
  // for a page change.
  const [savedEdit, setSavedEdit] = useState<{ saleId: string; receiptNumber: string; total: number } | null>(null);
  // Which weight box to put the cursor in (after a weight product was added or scanned again).
  const [focusWeight, setFocusWeight] = useState<{ id: string; n: number } | null>(null);
  const searchArea = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusWeight) return;
    const box = document.querySelector<HTMLInputElement>(`input[data-weight-for="${focusWeight.id}"]`);
    box?.focus();
    box?.select();
  }, [focusWeight]);
  const [answer, setAnswer] = useState<{ key: string; quote: Quote } | null>(null);
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const payLock = useRef(false);

  // ---- what is sent to the server ----
  const sendable = useMemo(
    () =>
      lines
        .map((line) => ({ productId: line.productId, packId: line.packId, free: line.free, quantity: quantityOf(line) }))
        .filter((line): line is { productId: string; packId: string | null; free: boolean; quantity: number } => line.quantity !== null),
    [lines],
  );
  const sendableSets = useMemo(
    () =>
      cartSets.flatMap((set) => {
        const count = parseWhole(set.qty);
        return count !== null && count >= 1 ? [{ setId: set.setId, quantity: count }] : [];
      }),
    [cartSets],
  );
  // The tax rates of the products in the cart, from the server's latest quote (highest first).
  const quotedRates = sendable.length > 0 || sendableSets.length > 0 ? (answer?.quote.rates ?? []) : [];
  // Every active tax rate always has its discount box (the 10% one also covers the delivery charges); a rate with
  // nothing to discount yet (base 0) is shown but can't be used.
  const rates = [...new Set([...discountRates, ...quotedRates.map((entry) => entry.rate)])]
    .sort((a, b) => b - a)
    .map((rate) => ({ rate, base: quotedRates.find((entry) => entry.rate === rate)?.base ?? 0 }));
  const discountEntries = rates.map(({ rate, base }) => {
    const entry = base > 0 ? (rateDiscounts[String(rate)] ?? { kind: "none" as DiscountKind, text: "" }) : { kind: "none" as DiscountKind, text: "" };
    const value = entry.kind === "none" ? null : parseWhole(entry.text);
    // More yen than the products of this rate cost: said under THIS box, not in a general message.
    const tooLarge = entry.kind === "amount" && value !== null && value > base;
    const invalid = entry.kind !== "none" && entry.text.trim() !== "" && (value === null || value < 1 || (entry.kind === "percent" && value > 100) || tooLarge);
    return { rate, base, kind: entry.kind, text: entry.text, value, invalid, tooLarge };
  });
  const discountInvalid = discountEntries.some((entry) => entry.invalid);
  const givenKey = JSON.stringify(discountEntries.flatMap((entry) => (entry.kind !== "none" && entry.value !== null && !entry.invalid ? [{ rate: entry.rate, type: entry.kind, value: entry.value }] : [])));
  const discountNeedsNote = givenKey !== "[]" && discountNote.trim() === "";
  const anyFree = lines.some((line) => line.free);
  const freeNeedsNote = anyFree && freeNote.trim() === "";
  const customerId = customer?.id ?? null;
  const delivery = fulfillment === "delivery";
  // The cash-on-delivery fee box: only on a home delivery paid by cash on delivery. Empty means no fee.
  const activeFeeCodes = (["cod"] as const).filter(() => delivery && method === "cod");
  const feeInvalid = activeFeeCodes.some((code) => {
    const typed = feeTexts[code].trim();
    if (typed === "") return false;
    const value = parseWhole(typed);
    return value === null || value < 1;
  });
  const feeKey = JSON.stringify(
    activeFeeCodes.map((code) => [code, feeTexts[code]]),
  );
  const fees = useMemo(
    () =>
      activeFeeCodes.flatMap((code) => {
        const value = parseWhole(feeTexts[code]);
        return value !== null && value >= 1 ? [{ code, amount: value }] : [];
      }),
    // feeKey stands for the typed amounts that matter
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [feeKey],
  );
  // Parcels: the number typed (1-20), then each of the first that many rows.
  const parcelCountValue = parseWhole(parcelCountText);
  const parcelCount = parcelCountValue !== null && parcelCountValue >= 1 && parcelCountValue <= MAX_PARCELS ? parcelCountValue : 0;
  const parcelCountBad = parcelCountText.trim() !== "" && parcelCount === 0;
  const shownParcels = delivery ? parcelRows.slice(0, parcelCount) : [];
  const parcelChecks = shownParcels.map((row) => {
    const deliveryFee = parseWhole(row.delivery);
    const extraFee = parseWhole(row.extra);
    const deliveryOk = deliveryFee !== null && deliveryFee >= 1;
    const extraOk = !parcelHasExtraFee(row.kind) || (extraFee !== null && extraFee >= 1);
    return { deliveryFee, extraFee, deliveryBad: row.delivery.trim() !== "" && !deliveryOk, extraBad: row.extra.trim() !== "" && parcelHasExtraFee(row.kind) && !extraOk, complete: deliveryOk && extraOk };
  });
  const parcelsIncomplete = delivery && (parcelCount === 0 || parcelChecks.some((check) => !check.complete));
  const parcelsKey = JSON.stringify(
    shownParcels.flatMap((row, index) => (parcelChecks[index].complete ? [{ kind: row.kind, deliveryFee: parcelChecks[index].deliveryFee, extraFee: parcelHasExtraFee(row.kind) ? parcelChecks[index].extraFee : null }] : [])),
  );
  const quoteKey = JSON.stringify({ sendable, sendableSets, customerId, givenKey, fees, parcelsKey, refresh });

  // The server prices the cart (after a short pause) every time something changes.
  useEffect(() => {
    if (sendable.length === 0 && sendableSets.length === 0) return;
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const response = await quoteCart({ lines: sendable, sets: sendableSets, customerId, discount: discountOf(givenKey), fees, parcels: JSON.parse(parcelsKey), editSaleId: edit?.saleId });
        if (!stale && response.status === "ok") setAnswer({ key: quoteKey, quote: response.quote });
      } catch {
        // The next change asks again.
      }
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [quoteKey, sendable, sendableSets, customerId, givenKey, fees, parcelsKey, edit?.saleId]);

  // With nothing priceable in the cart (a weight line still waiting for its weight, or a
  // quantity that is not valid) there is nothing to ask the server, so nothing is "updating".
  const anythingToPrice = sendable.length > 0 || sendableSets.length > 0;
  const quote = anythingToPrice && answer ? answer.quote : null;
  const updating = anythingToPrice && (!answer || answer.key !== quoteKey);
  const byLine = new Map<string, QuoteLine>((quote?.lines ?? []).map((line) => [lineId(line), line]));
  const bySet = new Map<string, QuoteSet>((quote?.sets ?? []).map((set) => [set.setId, set]));

  // ---- the cart ----
  function addProduct(product: ProductSuggestion) {
    setFailure(null);
    const packId = product.packId;
    // A pack takes its contents out of the stock, so only whole packs that are on the shelf can be sold.
    const available = packId ? Math.floor(product.stockQuantity / (product.packContents ?? 1)) : product.stockQuantity;
    if (available <= 0) {
      setNotice(t.outOfStock(product.sku));
      return;
    }
    const current = linesRef.current;
    const id = lineKey(product.productId, packId);
    const existing = current.find((line) => lineId(line) === id);
    const fields = {
      productId: product.productId,
      packId,
      packNameTh: product.packNameTh,
      packNameJa: product.packNameJa,
      packContents: product.packContents,
      packInKg: product.packInKg,
      free: false,
      sku: product.sku,
      nameTh: product.nameTh,
      nameJa: product.nameJa,
      listPrice: product.standardPrice,
      stock: available,
    };
    // A product sold by weight is weighed, never counted: scanning it again goes to its weight
    // box (to type the next bag as "0.435+0.52"), and a new line waits for its weight.
    if (product.soldByWeight) {
      setNotice(null);
      if (!existing) commit([...current, { ...fields, soldByWeight: true, qty: "" }]);
      setFocusWeight((previous) => ({ id: product.productId, n: (previous?.n ?? 0) + 1 }));
      return;
    }
    const next = (quantityOf(existing ?? { soldByWeight: false, qty: "0" }) ?? 0) + 1;
    if (next > available) {
      setNotice(t.noMore(product.sku, available));
      return;
    }
    setNotice(null);
    commit(
      existing
        ? current.map((line) => (lineId(line) === id ? { ...line, qty: String(next) } : line))
        : [...current, { ...fields, soldByWeight: false, qty: "1" }],
    );
  }

  function addSet(item: SetSuggestion) {
    setFailure(null);
    const name = lang === "th" ? item.nameTh : item.nameJa;
    if (item.available <= 0) {
      setNotice(t.setOutOfStock(name));
      return;
    }
    const current = setsRef.current;
    const existing = current.find((set) => set.setId === item.id);
    const next = (existing ? (parseWhole(existing.qty) ?? 0) : 0) + 1;
    if (next > item.available) {
      setNotice(t.setNoMore(name, item.available));
      return;
    }
    setNotice(null);
    commitSets(
      existing
        ? current.map((set) => (set.setId === item.id ? { ...set, qty: String(next), available: item.available } : set))
        : [...current, { setId: item.id, nameTh: item.nameTh, nameJa: item.nameJa, qty: "1", available: item.available, items: item.items }],
    );
  }
  const setSetQty = (setId: string, qty: string) => {
    setFailure(null);
    commitSets(setsRef.current.map((set) => (set.setId === setId ? { ...set, qty } : set)));
  };
  const stepSet = (set: CartSet, delta: number) => {
    const next = (parseWhole(set.qty) ?? 0) + delta;
    if (next < 1) return;
    if (next > set.available) {
      setNotice(t.setNoMore(lang === "th" ? set.nameTh : set.nameJa, set.available));
      return;
    }
    setNotice(null);
    setSetQty(set.setId, String(next));
  };
  const removeSet = (setId: string) => {
    setFailure(null);
    commitSets(setsRef.current.filter((set) => set.setId !== setId));
  };
  const addSuggestion = (item: Suggestion) => (item.kind === "set" ? addSet(item) : addProduct(item));

  function onEnter(query: string, found: Suggestion[]): boolean {
    const wanted = query.normalize("NFKC").trim();
    const exact = found.find((item) => item.kind !== "set" && (item.sku.toLowerCase() === wanted.toLowerCase() || item.barcode === wanted));
    const pick = exact ?? (found.length === 1 ? found[0] : undefined);
    if (pick) {
      addSuggestion(pick);
      return true;
    }
    setNotice(found.length === 0 ? t.notFound : t.several);
    return false;
  }

  const setQty = (id: string, qty: string) => {
    setFailure(null);
    commit(linesRef.current.map((line) => (lineId(line) === id ? { ...line, qty } : line)));
  };
  const step = (line: CartLine, delta: number) => {
    const current = quantityOf(line) ?? 0;
    const next = Math.round((current + delta) * 1000) / 1000;
    if (next <= 0) return;
    if (next > line.stock) {
      setNotice(t.noMore(line.sku, line.stock));
      return;
    }
    setNotice(null);
    setQty(lineId(line), String(next));
  };
  // Marks a line free (or paid again). If the line it turns into already exists, the two are joined.
  const toggleFree = (id: string) => {
    setFailure(null);
    const current = linesRef.current;
    const line = current.find((candidate) => lineId(candidate) === id);
    if (!line) return;
    const turned = { ...line, free: !line.free };
    const twin = current.find((candidate) => lineId(candidate) === lineId(turned));
    if (!twin) {
      commit(current.map((candidate) => (candidate === line ? turned : candidate)));
      return;
    }
    const sum = (quantityOf(line) ?? 0) + (quantityOf(twin) ?? 0);
    const joined = { ...twin, qty: line.soldByWeight ? twin.qty : String(Math.min(sum, twin.stock)) };
    commit(current.filter((candidate) => candidate !== line).map((candidate) => (candidate === twin ? joined : candidate)));
  };
  const removeLine = (id: string) => {
    setFailure(null);
    commit(linesRef.current.filter((line) => lineId(line) !== id));
  };

  // ---- payment ----
  const total = quote?.total ?? null;
  const cash = parseWhole(cashText);
  // Only a cash payment has to cover the total here; a transfer or cash on delivery takes nothing at the counter.
  const cashOk = method !== "cash" || total === 0 || (cash !== null && total !== null && cash >= total);
  const change = method === "cash" && total !== 0 && cash !== null && total !== null && cash >= total ? cash - total : null;
  const quantitiesValid = lines.every((line) => quantityOf(line) !== null) && cartSets.every((set) => (parseWhole(set.qty) ?? 0) >= 1);
  const recipientOk = cleanRecipient(recipient) !== null;
  const deliveryOk = !delivery || (recipientOk && !feeInvalid && !parcelsIncomplete);
  const canPay =
    !done && !paying && !updating && quote?.ready === true && quantitiesValid && !discountInvalid && !discountNeedsNote && !freeNeedsNote && cashOk && deliveryOk;

  // Why the Pay button is switched off, in plain words next to it (not only a faded button).
  const blockers: string[] = [];
  if (!done && !paying && !updating && !canPay) {
    const waitingForWeight = lines.some((line) => line.soldByWeight && line.qty.trim() === "");
    if (lines.length === 0 && cartSets.length === 0) blockers.push(t.blocks.cart);
    if (waitingForWeight) blockers.push(t.blocks.weight);
    if (lines.some((line) => !(line.soldByWeight && line.qty.trim() === "") && quantityOf(line) === null) || cartSets.some((set) => (parseWhole(set.qty) ?? 0) < 1)) blockers.push(t.blocks.quantity);
    if ((lines.length > 0 || cartSets.length > 0) && quantitiesValid && quote && !quote.ready) blockers.push(t.blocks.items);
    if (delivery) {
      const missing = recipientProblems(recipient);
      if (missing.length > 0) blockers.push(t.blocks.recipient(missing.map((field: RecipientField) => t.recipientFields[field]).join(", ")));
      if (feeInvalid) blockers.push(t.blocks.fee);
      if (parcelCount === 0) blockers.push(t.blocks.parcelCount);
      else if (parcelsIncomplete) blockers.push(t.blocks.parcelFees);
    }
    if (discountInvalid) blockers.push(t.blocks.discount);
    if (discountNeedsNote) blockers.push(t.blocks.discountNote);
    if (freeNeedsNote) blockers.push(t.blocks.free);
    if (method === "cash" && !cashOk) blockers.push(t.blocks.cash);
  }

  async function pay() {
    if (!canPay || payLock.current) return;
    payLock.current = true;
    setPaying(true);
    setFailure(null);
    if (edit) {
      try {
        const response = await saveOrderEdit({
          saleId: edit.saleId,
          lines: sendable,
          sets: sendableSets,
          discount: discountOf(givenKey),
          discountNote: discountNote.trim(),
          printNote: printNote.trim(),
          free: anyFree ? { reason: freeReason, note: freeNote.trim() } : null,
          fees,
          parcels: JSON.parse(parcelsKey),
        });
        if (response.status === "ok") {
          setSavedEdit({ saleId: response.saleId, receiptNumber: response.receiptNumber, total: response.total });
          payLock.current = false;
          setPaying(false);
          return;
        }
        setFailure(response);
        setRefresh((value) => value + 1);
      } catch {
        setFailure({ status: "error", message: "ERROR" });
      }
      payLock.current = false;
      setPaying(false);
      return;
    }
    const key = JSON.stringify({ quoteKey, method, cash, fulfillment, recipient, carrier, freeReason, freeNote, discountNote, printNote });
    // A retry of the same cart reuses the id, so a repeat can never make a second sale.
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    try {
      const response = await checkoutSale({
        requestId: attempt.current.id,
        lines: sendable,
        sets: sendableSets,
        customerId,
        discount: discountOf(givenKey),
        discountNote: discountNote.trim(),
        printNote: printNote.trim(),
        free: anyFree ? { reason: freeReason, note: freeNote.trim() } : null,
        fulfillment: delivery ? { type: "delivery", recipient, carrier } : { type: "pickup" },
        fees,
        parcels: delivery ? JSON.parse(parcelsKey) : [],
        payment:
          method === "cash"
            ? { method: "cash", cashReceived: cash ?? 0 }
            : method === "cod"
              ? { method: "cod" }
              : { method: "bank_transfer" },
      });
      if (response.status === "ok") setDone(response);
      else {
        setFailure(response);
        setRefresh((value) => value + 1);
      }
    } catch {
      setFailure({ status: "error", message: "ERROR" });
    } finally {
      payLock.current = false;
      setPaying(false);
    }
  }

  // A customer's saved address fills the empty delivery fields (never overwriting typing).
  async function fillFromCustomer(id: string) {
    try {
      const saved = await customerDeliveryDetails(id);
      if (!saved) return;
      setRecipient((current) => ({
        name: current.name || saved.name,
        phone: current.phone || saved.phone,
        postalCode: current.postalCode || saved.postalCode,
        address: current.address || saved.address,
      }));
    } catch {
      // The form can be filled by hand.
    }
  }

  function chooseFulfillment(next: "pickup" | "delivery") {
    setFulfillment(next);
    setFailure(null);
    if (next === "pickup") setMethod((current) => (current === "cod" ? "cash" : current));
    else if (customer) void fillFromCustomer(customer.id);
  }

  function newSale() {
    commit([]);
    commitSets([]);
    setCustomer(null);
    setRateDiscounts({});
    setDiscountNote("");
    setPrintNote("");
    setMethod("cash");
    setCashText("");
    setFreeReason("gift");
    setFreeNote("");
    setFulfillment("pickup");
    setRecipient({ name: "", phone: "", postalCode: "", address: "" });
    setCarrier("yamato");
    setFeeTexts({ shipping: "", cool: "", cod: "" });
    setParcelCountText("");
    setParcelRows([]);
    setNotice(null);
    setFailure(null);
    setDone(null);
    setAnswer(null);
    attempt.current = null;
  }

  if (savedEdit) {
    return (
      <section role="status" className="mx-auto max-w-lg space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center" data-testid="edit-saved">
        <p className="text-xl font-bold text-emerald-800">{t.savedTitle}</p>
        <p className="text-sm text-slate-600">{t.receiptNo}</p>
        <p className="font-mono text-2xl font-bold">{savedEdit.receiptNumber}</p>
        <p className="text-sm text-slate-600">{t.newTotal}</p>
        <p className="text-3xl font-bold">{yen(savedEdit.total)}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link href={`/sales/${savedEdit.saleId}?saved=edited`} className={buttonClasses("primary")}>
            <Icon name="receipt" className="size-3.5" />
            {t.viewOrder}
          </Link>
          <Link href={`/sales/${savedEdit.saleId}?view=note`} className={buttonClasses("search")}>
            <Icon name="file" className="size-3.5" />
            {t.deliveryNote}
          </Link>
        </div>
      </section>
    );
  }

  if (done) {
    return (
      <section role="status" className="mx-auto max-w-lg space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
        <p className="text-xl font-bold text-emerald-800">{t.done}</p>
        <p className="text-sm text-slate-600">{t.receiptNo}</p>
        <p className="font-mono text-2xl font-bold" data-testid="receipt-number">{done.receiptNumber}</p>
        <p className="text-3xl font-bold">{yen(done.total)}</p>
        {delivery ? (
          <div className="rounded-xl bg-white p-3 text-left text-sm" data-testid="delivery-summary">
            <p className="font-semibold">{t.deliveryOrder} · {lang === "th" ? CARRIER_NAMES[carrier].th : CARRIER_NAMES[carrier].ja} ({CARRIER_NAMES[carrier].en})</p>
            <p>{t.shipTo}: {recipient.name}</p>
            <p className="text-slate-600">〒{cleanRecipient(recipient)?.postalCode ?? recipient.postalCode} {recipient.address}</p>
            {method === "cod" ? <p className="mt-1 font-semibold text-amber-700">{t.toCollect}: {yen(done.total)}</p> : null}
          </div>
        ) : null}
        {done.changeGiven !== null ? (
          <p className="text-lg">
            {t.changeGiven}: <span className="font-bold">{yen(done.changeGiven)}</span>
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-center gap-3">
          <a href={`/sales/${done.saleId}`} target="_blank" rel="noopener noreferrer" className={buttonClasses("primary")}>
            <Icon name="receipt" className="size-3.5" />
            {t.receipt}
          </a>
          {delivery ? (
            <a href={`/sales/${done.saleId}?view=note`} target="_blank" rel="noopener noreferrer" className={buttonClasses("search")}>
              <Icon name="file" className="size-3.5" />
              {t.deliveryNote}
            </a>
          ) : null}
          <button type="button" onClick={newSale} className={buttonClasses("success")}>
            <Icon name="plus" className="size-3.5" />
            {t.newSale}
          </button>
          {canCancel ? (
            <a href={`/sales/${done.saleId}/cancel`} className={buttonClasses("danger")}>
              <Icon name="ban" className="size-3.5" />
              {t.cancelSale}
            </a>
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <>
    {edit ? (
      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 px-4 py-3" data-testid="edit-banner">
        <span className="grid size-8 place-items-center rounded-lg bg-amber-100 text-amber-700"><Icon name="box" className="size-[18px]" /></span>
        <p className="min-w-0 flex-1 text-sm font-bold text-amber-950">{t.editTitle(edit.receiptNumber)}</p>
        <InfoTip text={t.editInfo} />
        <Link href={`/sales/${edit.saleId}`} className={buttonClasses("ghost")}>{t.editBack}</Link>
      </div>
    ) : null}
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="space-y-4">
        <div ref={searchArea}>
          <Panel icon="scan" title={t.searchLabel} tone="indigo" badge={<InfoTip text={t.searchInfo} />}>
          <div className="p-4">
            <div className="min-w-0 flex-1">
              <SearchCombobox<Suggestion>
                endpoint="/api/products/suggest-sale"
                label={t.searchLabel}
                placeholder={t.searchPlaceholder}
                emptyText={t.empty}
                loadingText={t.searching}
                hideLabel
                autoFocus
                clearOnSelect
                scanLang={lang}
                onSelect={addSuggestion}
                onEnter={onEnter}
                renderItem={(item, query) => {
                  const primary = lang === "th" ? item.nameTh : item.nameJa;
                  if (item.kind === "set") {
                    return (
                      <div className={`flex items-center gap-3 ${item.available <= 0 ? "opacity-60" : ""}`} data-testid="set-suggestion">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold">
                            <Highlight value={primary} query={query} />
                            <span className="ml-1.5 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-800">{t.setTag}</span>
                          </p>
                          <p className="truncate text-xs text-slate-500">
                            {item.items.map((entry) => `${lang === "th" ? entry.nameTh : entry.nameJa} × ${entry.quantity}`).join(" + ")}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-sm font-semibold">{yen(item.price)}</p>
                          <p className={`text-xs ${item.available <= 0 ? "font-semibold text-red-600" : "text-slate-500"}`}>
                            {item.available <= 0 ? t.out : `${t.stock} ${item.available}`}
                          </p>
                        </div>
                      </div>
                    );
                  }
                  const out = item.packId ? item.stockQuantity < (item.packContents ?? 1) : item.stockQuantity <= 0;
                  return (
                    <div className={`flex items-center gap-3 ${out ? "opacity-60" : ""} ${item.packId ? "ml-4 border-l-2 border-amber-300 pl-3" : ""}`}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">
                          <Highlight value={primary} query={query} />
                          {item.packId ? (
                            <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{packLabel(lang, item)}</span>
                          ) : null}
                        </p>
                        <p className="truncate font-mono text-xs text-slate-500">
                          <Highlight value={item.sku} query={query} />
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-semibold">{yen(item.standardPrice)}{item.soldByWeight ? "/kg" : ""}</p>
                        <p className={`text-xs ${out ? "font-semibold text-red-600" : "text-slate-500"}`}>
                          {out ? t.out : `${t.stock} ${item.stockQuantity}${item.soldByWeight ? " kg" : ""}`}
                        </p>
                      </div>
                    </div>
                  );
                }}
              />
            </div>
          {notice ? (
            <p role="status" className="mt-2 rounded-lg bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-800">
              {notice}
            </p>
          ) : null}
          </div>
          </Panel>
        </div>

        <Panel
          icon="cart"
          title={t.cart}
          tone="sky"
          label={t.cart}
          badge={lines.length + cartSets.length > 0 ? <span className="rounded-full bg-sky-600 px-2 py-0.5 text-xs font-bold text-white">{lines.length + cartSets.length}</span> : null}
        >
          {lines.length === 0 && cartSets.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-5 py-8 text-center text-sm text-slate-500">
              <span className="grid size-12 place-items-center rounded-full bg-sky-50 text-sky-500"><Icon name="cart" className="size-6" /></span>
              {t.cartEmpty}
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {lines.map((line) => {
                const priced = byLine.get(lineId(line));
                const primary = lang === "th" ? line.nameTh : line.nameJa;
                const secondary = lang === "th" ? line.nameJa : line.nameTh;
                const parsed = quantityOf(line);
                // A weight line waits for its weight: that is a prompt, not an error.
                const waiting = line.soldByWeight && line.qty.trim() === "";
                const problem: QuoteProblem | null = waiting ? null : parsed === null ? "invalid_quantity" : (priced?.problem ?? null);
                const problemText = !problem
                  ? null
                  : problem === "out_of_stock"
                    ? t.problems.out_of_stock(line.packId ? Math.floor((priced?.stock ?? 0) / (line.packContents ?? 1)) : (priced?.stock ?? line.stock))
                    : t.problems[problem];
                return (
                  <li key={lineId(line)} data-testid="cart-line" data-sku={line.sku} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                    <div className="min-w-0 flex-1 basis-48">
                      <p className="truncate text-sm font-semibold">
                        {priced && priced.ratePercentage === REDUCED_TAX_RATE ? <span aria-label="reduced rate">※</span> : null}
                        {primary}
                        {line.free ? (
                          <span data-testid="free-tag" className="ml-1.5 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">{t.freeTag}</span>
                        ) : null}
                        {line.packId ? (
                          <span data-testid="pack-tag" className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                            {packLabel(lang, line)}
                          </span>
                        ) : null}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        <span className="font-mono">{line.sku}</span> · {secondary}
                      </p>
                      <p className="text-xs text-slate-500">
                        {!priced ? (
                          <>{yen(line.listPrice)} {line.packId ? t.perPack : line.soldByWeight ? t.perKg : t.perUnit}</>
                        ) : (
                          <>
                            {yen(priced.unitPrice)} {line.packId ? t.perPack : line.soldByWeight ? t.perKg : t.perUnit}
                            {priced.priceSource === "group" ? (
                              <span className="ml-1 rounded-full bg-indigo-100 px-1.5 text-[10px] font-semibold text-indigo-700">{t.groupPrice}</span>
                            ) : null}
                          </>
                        )}
                      </p>
                      {priced?.bundle ? (
                        <p data-testid="bundle-note" className="text-xs font-semibold text-emerald-700">
                          ✓ {t.bundle(
                            priced.bundle.packs,
                            `${lang === "th" ? priced.bundle.packNameTh : priced.bundle.packNameJa} (${priced.bundle.packContents})`,
                            yen(priced.bundle.packPrice),
                            priced.bundle.rest,
                            yen(priced.unitPrice),
                          )}
                        </p>
                      ) : null}
                      {waiting ? <p className="text-xs font-semibold text-amber-700" data-testid="weight-prompt">{t.enterWeight}</p> : null}
                      {problemText ? <p role="alert" className="text-xs font-semibold text-red-600">{problemText}</p> : null}
                    </div>
                    {line.soldByWeight ? (
                      <div className="flex flex-col items-end gap-0.5" role="group" aria-label={t.qty}>
                        <div className="flex items-center gap-1">
                          <input
                            aria-label={`${t.qty} ${line.sku}`}
                            data-weight-for={line.productId}
                            inputMode="decimal"
                            autoComplete="off"
                            placeholder="0.000"
                            title={t.weightHint}
                            value={line.qty}
                            onChange={(event) => setQty(lineId(line), event.target.value)}
                            onFocus={(event) => event.currentTarget.select()}
                            onKeyDown={(event) => {
                              // Enter ends the weighing: back to the search box for the next product.
                              if (event.key !== "Enter") return;
                              event.preventDefault();
                              if (parsed !== null) searchArea.current?.querySelector<HTMLInputElement>('input[role="combobox"]')?.focus();
                            }}
                            className={`h-9 w-28 rounded-lg border px-2 text-center ${problem ? "border-red-400 bg-red-50" : waiting ? "border-amber-400 bg-amber-50" : "border-line"}`}
                          />
                          <span className="text-sm font-semibold text-slate-600">kg</span>
                        </div>
                        {parsed !== null && isWeightSum(line.qty) ? (
                          <p className="text-xs text-slate-500" data-testid="weight-sum">{t.weightTotal}: {parsed} kg</p>
                        ) : null}
                      </div>
                    ) : (
                      <div className="flex items-center gap-1" role="group" aria-label={t.qty}>
                        <button
                          type="button"
                          aria-label={t.minus}
                          disabled={(parsed ?? 0) <= 1}
                          onClick={() => step(line, -1)}
                          className="grid size-9 cursor-pointer place-items-center rounded-lg bg-slate-100 text-lg font-bold hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          −
                        </button>
                        <input
                          aria-label={`${t.qty} ${line.sku}${line.packId ? ` ${lang === "th" ? line.packNameTh : line.packNameJa}` : ""}`}
                          inputMode="decimal"
                          value={line.qty}
                          onChange={(event) => setQty(lineId(line), event.target.value)}
                          className={`h-9 w-20 rounded-lg border px-2 text-center ${problem ? "border-red-400 bg-red-50" : "border-line"}`}
                        />
                        <button
                          type="button"
                          aria-label={t.plus}
                          disabled={(parsed ?? 0) + 1 > line.stock}
                          onClick={() => step(line, 1)}
                          className="grid size-9 cursor-pointer place-items-center rounded-lg bg-slate-100 text-lg font-bold hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          +
                        </button>
                      </div>
                    )}
                    <p className={`w-24 text-right font-semibold ${updating ? "opacity-40" : ""}`}>
                      {priced?.lineTotal != null ? yen(priced.lineTotal) : "—"}
                    </p>
                    {canGiveFree ? (
                      <button
                        type="button"
                        aria-pressed={line.free}
                        aria-label={`${t.freeButton} ${line.sku}${line.packId ? ` ${lang === "th" ? line.packNameTh : line.packNameJa}` : ""}`}
                        onClick={() => toggleFree(lineId(line))}
                        className={`inline-flex h-9 cursor-pointer items-center gap-1 rounded-lg border px-2 text-xs font-semibold ${line.free ? "border-emerald-400 bg-emerald-50 text-emerald-800" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                      >
                        <Icon name="gift" />
                        {t.freeButton}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      aria-label={`${t.remove} ${line.sku}${line.packId ? ` ${lang === "th" ? line.packNameTh : line.packNameJa}` : ""}`}
                      onClick={() => removeLine(lineId(line))}
                      className="grid size-9 cursor-pointer place-items-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Icon name="close" />
                    </button>
                  </li>
                );
              })}
              {cartSets.map((set) => {
                const priced = bySet.get(set.setId);
                const count = parseWhole(set.qty);
                const name = lang === "th" ? set.nameTh : set.nameJa;
                const other = lang === "th" ? set.nameJa : set.nameTh;
                const problem = count === null || count < 1 ? "invalid_quantity" : (priced?.problem ?? null);
                const problemText = !problem ? null : t.setProblems[problem];
                const shown = priced && priced.items.length > 0
                  ? priced.items.map((item) => ({ key: item.sku, name: lang === "th" ? item.nameTh : item.nameJa, quantity: item.quantity, price: item.unitPrice }))
                  : set.items.map((item) => ({ key: item.sku, name: lang === "th" ? item.nameTh : item.nameJa, quantity: item.quantity * (count ?? 1), price: item.price }));
                return (
                  <li key={`set-${set.setId}`} data-testid="cart-set" data-set={set.nameJa} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                    <div className="min-w-0 flex-1 basis-48">
                      <p className="truncate text-sm font-semibold">
                        {name}
                        <span data-testid="set-tag" className="ml-1.5 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-800">{t.setTag}</span>
                      </p>
                      <p className="truncate text-xs text-slate-500">{other}</p>
                      <ul className="mt-1 space-y-0.5 border-l-2 border-violet-200 pl-2 text-xs text-slate-600" aria-label={t.setHolds}>
                        {shown.map((item) => (
                          <li key={item.key} data-testid="set-item" className="flex justify-between gap-3">
                            <span className="truncate">{item.quantity} × {item.name}</span>
                            <span className="shrink-0 tabular-nums">{yen(item.price)}</span>
                          </li>
                        ))}
                      </ul>
                      {problemText ? <p role="alert" className="text-xs font-semibold text-red-600">{problemText}</p> : null}
                    </div>
                    <div className="flex items-center gap-1" role="group" aria-label={t.qty}>
                      <button
                        type="button"
                        aria-label={`${t.minus} ${set.nameJa}`}
                        disabled={(count ?? 0) <= 1}
                        onClick={() => stepSet(set, -1)}
                        className="grid size-9 cursor-pointer place-items-center rounded-lg bg-slate-100 text-lg font-bold hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        −
                      </button>
                      <input
                        aria-label={`${t.qty} ${set.nameJa}`}
                        inputMode="numeric"
                        value={set.qty}
                        onChange={(event) => setSetQty(set.setId, event.target.value)}
                        className={`h-9 w-20 rounded-lg border px-2 text-center ${problem ? "border-red-400 bg-red-50" : "border-line"}`}
                      />
                      <button
                        type="button"
                        aria-label={`${t.plus} ${set.nameJa}`}
                        disabled={(count ?? 0) + 1 > set.available}
                        onClick={() => stepSet(set, 1)}
                        className="grid size-9 cursor-pointer place-items-center rounded-lg bg-slate-100 text-lg font-bold hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        +
                      </button>
                    </div>
                    <p className={`w-24 text-right font-semibold ${updating ? "opacity-40" : ""}`} data-testid="set-total">
                      {priced?.total != null ? yen(priced.total) : "—"}
                    </p>
                    <button
                      type="button"
                      aria-label={`${t.remove} ${set.nameJa}`}
                      onClick={() => removeSet(set.setId)}
                      className="grid size-9 cursor-pointer place-items-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Icon name="close" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>

      <aside className="space-y-4">
        {canPickCustomer || edit ? (
          <Panel icon="user" title={t.customer} tone="amber">
            <div className="p-4">
            {customer ? (
              <div>
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold" data-testid="customer-name">{customer.name}</p>
                    <p className="text-xs text-slate-500">{customer.groupName}{customer.phone ? ` · ${customer.phone}` : ""}</p>
                  </div>
                  {edit ? null : (
                    <button type="button" onClick={() => { setCustomer(null); setFailure(null); }} className={buttonClasses("neutral")}>
                      {t.clearCustomer}
                    </button>
                  )}
                </div>
                {quote?.customerProblem ? (
                  <p role="alert" className="mt-1 text-xs font-semibold text-red-600">{t.customerProblems[quote.customerProblem]}</p>
                ) : null}
              </div>
            ) : edit ? (
              <p className="text-xs text-slate-500">{t.guest}</p>
            ) : (
              <div>
                <SearchCombobox<CustomerSuggestion>
                  endpoint="/api/customers/suggest"
                  label={t.customerSearch}
                  placeholder={t.customerPlaceholder}
                  emptyText={t.customerEmpty}
                  loadingText={t.searching}
                  hideLabel
                  clearOnSelect
                  onSelect={(item) => {
                    setCustomer(item);
                    setFailure(null);
                    if (delivery) void fillFromCustomer(item.id);
                  }}
                  renderItem={(item, query) => (
                    <div>
                      <p className="text-sm font-semibold"><Highlight value={item.name} query={query} /></p>
                      <p className="text-xs text-slate-500">{item.groupName}{item.phone ? ` · ${item.phone}` : ""}</p>
                    </div>
                  )}
                />
                <p className="mt-1 text-xs text-slate-500">{t.guest}</p>
              </div>
            )}
            </div>
          </Panel>
        ) : null}

        <Panel icon="truck" title={t.fulfillment} tone="indigo">
          <div className="space-y-3 p-4">
          {edit ? (
            <div className="space-y-1 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm" data-testid="edit-delivery">
              <p className="font-semibold">{recipient.name} · {lang === "th" ? CARRIER_NAMES[carrier].th : CARRIER_NAMES[carrier].ja}</p>
              <p className="text-slate-600">〒{recipient.postalCode} {recipient.address}</p>
              <p className="text-slate-600">{recipient.phone}</p>
              <p className="pt-1 text-xs text-slate-500">{t.fixedDelivery}</p>
            </div>
          ) : (
          <div role="radiogroup" aria-label={t.fulfillment} className={segmentGroup}>
            {([["pickup", t.pickup, "store"], ["delivery", t.delivery, "truck"]] as const).map(([value, label, icon]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={fulfillment === value}
                onClick={() => chooseFulfillment(value)}
                className={segmentButton(fulfillment === value)}
              >
                <Icon name={icon} />
                {label}
              </button>
            ))}
          </div>
          )}

          {delivery ? (
            <div className="space-y-3" data-testid="delivery-form">
            {edit ? null : (
            <SubGroup icon="pin" title={t.deliveryTitle}>
              {([
                ["name", t.recipientName, "text", 100],
                ["phone", t.recipientPhone, "tel", 40],
                ["postalCode", t.postalCode, "text", 20],
                ["address", t.address, "text", 300],
              ] as const).map(([field, label, type, max]) => (
                <label key={field} className="block text-xs font-semibold">
                  {label}
                  <input
                    type={type}
                    inputMode={field === "postalCode" || field === "phone" ? "numeric" : undefined}
                    autoComplete="off"
                    maxLength={max}
                    value={recipient[field]}
                    onChange={(event) => { setRecipient((current) => ({ ...current, [field]: event.target.value })); setFailure(null); }}
                    className="mt-1 h-10 w-full rounded-xl border border-line px-3 text-sm font-normal"
                  />
                </label>
              ))}
              <label className="block text-xs font-semibold">
                {t.carrier}
                <select
                  value={carrier}
                  onChange={(event) => { setCarrier(event.target.value as Carrier); setFailure(null); }}
                  className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-sm font-normal"
                >
                  {CARRIERS.map((code) => (
                    <option key={code} value={code}>
                      {(lang === "th" ? CARRIER_NAMES[code].th : CARRIER_NAMES[code].ja)} ({CARRIER_NAMES[code].en})
                    </option>
                  ))}
                </select>
              </label>
              {!recipientOk ? <p className="text-xs text-slate-500">{t.deliveryIncomplete}</p> : null}
            </SubGroup>
            )}
            <SubGroup icon="box" title={t.parcels}>
              {edit?.legacyParcel ? <p role="status" className="rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800" data-testid="legacy-parcel">{t.parcelLegacy}</p> : null}
              <label className="block text-xs font-semibold">
                {t.parcelCount}
                <input
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={2}
                  value={parcelCountText}
                  data-testid="parcel-count"
                  onChange={(event) => {
                    const text = event.target.value;
                    setParcelCountText(text);
                    setFailure(null);
                    // Rows are made as the number is typed (existing rows keep what was typed in them).
                    const wanted = parseWhole(text);
                    if (wanted !== null && wanted >= 1 && wanted <= MAX_PARCELS) {
                      setParcelRows((current) => (current.length >= wanted ? current : [...current, ...Array.from({ length: wanted - current.length }, () => ({ kind: "normal" as ParcelKind, delivery: "", extra: "" }))]));
                    }
                  }}
                  className={`mt-1 h-10 w-full rounded-xl border px-3 text-sm font-normal ${parcelCountBad ? "border-red-400 bg-red-50" : "border-line"}`}
                />
                {parcelCountBad ? <span role="alert" className="text-xs font-semibold text-red-600">{t.parcelCountBad}</span> : null}
              </label>
              {shownParcels.map((row, index) => {
                const check = parcelChecks[index];
                const change = (patch: Partial<{ kind: ParcelKind; delivery: string; extra: string }>) => {
                  setParcelRows((current) => current.map((entry, at) => (at === index ? { ...entry, ...patch } : entry)));
                  setFailure(null);
                };
                const cold = parcelHasExtraFee(row.kind);
                return (
                  <div key={index} data-testid="parcel-row" className="space-y-1 rounded-xl border border-slate-200 bg-white p-2">
                    <p className="text-xs font-bold">{t.parcelN(index + 1)}</p>
                    <div className="grid grid-cols-3 gap-2">
                      <label className="block text-[11px] font-semibold leading-tight">
                        {t.parcelDeliveryFee}
                        <input
                          aria-label={`${t.parcelDeliveryFee} ${index + 1}`}
                          inputMode="numeric"
                          autoComplete="off"
                          value={row.delivery}
                          placeholder="¥"
                          onChange={(event) => change({ delivery: event.target.value })}
                          className={`mt-1 h-10 w-full rounded-lg border px-2 text-right text-sm font-normal ${check.deliveryBad ? "border-red-400 bg-red-50" : "border-line"}`}
                        />
                      </label>
                      <label className="block text-[11px] font-semibold leading-tight">
                        {t.parcelType}
                        <select
                          aria-label={`${t.parcelType} ${index + 1}`}
                          value={row.kind}
                          onChange={(event) => change({ kind: event.target.value as ParcelKind, extra: parcelHasExtraFee(event.target.value as ParcelKind) ? row.extra : "" })}
                          className="mt-1 h-10 w-full rounded-lg border border-line bg-white px-1 text-sm font-normal"
                        >
                          {(["cool", "freeze", "normal"] as const).map((kind) => (
                            <option key={kind} value={kind}>{t.parcelKinds[kind]}</option>
                          ))}
                        </select>
                      </label>
                      {cold ? (
                        <label className="block text-[11px] font-semibold leading-tight">
                          {t.parcelExtraFee}
                          <input
                            aria-label={`${t.parcelExtraFee} ${index + 1}`}
                            inputMode="numeric"
                            autoComplete="off"
                            value={row.extra}
                            placeholder="¥"
                            onChange={(event) => change({ extra: event.target.value })}
                            className={`mt-1 h-10 w-full rounded-lg border px-2 text-right text-sm font-normal ${check.extraBad || row.extra.trim() === "" ? "border-amber-400 bg-amber-50" : "border-line"}`}
                          />
                        </label>
                      ) : (
                        <div aria-hidden="true" className="mt-[1.125rem] h-10 rounded-lg border border-slate-200 bg-[repeating-linear-gradient(135deg,#f1f5f9,#f1f5f9_4px,#e2e8f0_4px,#e2e8f0_5px)]" />
                      )}
                    </div>
                  </div>
                );
              })}
            </SubGroup>
            {activeFeeCodes.length > 0 ? (
            <SubGroup icon="receipt" title={t.fees}>
              {activeFeeCodes.map((code) => {
                const typed = feeTexts[code].trim();
                const value = parseWhole(typed);
                const bad = typed !== "" && (value === null || value < 1);
                return (
                  <label key={code} className="block text-xs font-semibold">
                    {lang === "th" ? FEE_NAMES[code].th : FEE_NAMES[code].ja} ({FEE_NAMES[code].en})
                    <input
                      inputMode="numeric"
                      autoComplete="off"
                      value={feeTexts[code]}
                      placeholder="¥"
                      onChange={(event) => { setFeeTexts((current) => ({ ...current, [code]: event.target.value })); setFailure(null); }}
                      className={`mt-1 h-10 w-full rounded-xl border px-3 text-right text-sm font-normal ${bad ? "border-red-400 bg-red-50" : "border-line"}`}
                    />
                    {bad ? <span role="alert" className="text-xs font-semibold text-red-600">{t.invalidFee}</span> : null}
                  </label>
                );
              })}
            </SubGroup>
            ) : null}
            </div>
          ) : null}
          </div>
        </Panel>

        <Panel icon="tag" title={t.discount} tone="amber">
          <div className="space-y-4 p-4" data-testid="discount-panel">
          {edit && edit.legacyDiscount > 0 ? (
            <p role="status" className="rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800" data-testid="legacy-discount">{t.discountLegacy(yen(edit.legacyDiscount))}</p>
          ) : null}
          {discountEntries.map((entry) => {
            const key = String(entry.rate);
            const set = (next: { kind: DiscountKind; text: string }) => { setRateDiscounts((current) => ({ ...current, [key]: next })); setFailure(null); };
            return (
              <div key={key} className="space-y-2" data-testid="rate-discount" data-rate={key}>
                <p className="text-sm font-semibold">
                  {t.discountOnRate(entry.rate)}
                  <span className="ml-2 text-xs font-normal text-slate-600">{entry.base > 0 ? t.discountBase(yen(entry.base)) : t.discountNothing}</span>
                </p>
                <div role="radiogroup" aria-label={`${t.discount} ${entry.rate}%`} className={segmentGroup}>
                  {([["none", t.discountNone, "ban"], ["amount", t.discountAmount, "yen"], ["percent", t.discountPercent, "percent"]] as const).map(([value, label, icon]) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={entry.kind === value}
                      disabled={entry.base === 0 && value !== "none"}
                      onClick={() => set({ kind: value, text: value === "none" ? "" : entry.text })}
                      className={segmentButton(entry.kind === value)}
                    >
                      <Icon name={icon} />
                      {label}
                    </button>
                  ))}
                </div>
                {entry.kind !== "none" ? (
                  <div>
                    <input
                      aria-label={`${t.discountValue} ${entry.rate}%`}
                      inputMode="numeric"
                      value={entry.text}
                      onChange={(event) => set({ kind: entry.kind, text: event.target.value })}
                      className={`h-10 w-full rounded-xl border px-3 ${entry.invalid ? "border-red-400 bg-red-50" : "border-line"}`}
                    />
                    {entry.invalid ? <p role="alert" className="mt-1 text-xs font-semibold text-red-600">{entry.tooLarge ? t.discountProblems.discount_too_large : t.invalidDiscount}</p> : null}
                  </div>
                ) : null}
              </div>
            );
          })}
          {quote?.discountProblem && !discountInvalid ? <p role="alert" className="text-xs font-semibold text-red-600">{t.discountProblems[quote.discountProblem]}</p> : null}
          {discountEntries.some((entry) => entry.kind !== "none") ? (
            <label className="block text-xs font-semibold">
              {t.discountReason} <span className="font-normal text-slate-600">· {t.discountReasonHint}</span>
              <input
                value={discountNote}
                maxLength={300}
                autoComplete="off"
                onChange={(event) => { setDiscountNote(event.target.value); setFailure(null); }}
                data-testid="discount-reason"
                className={`mt-1 h-10 w-full rounded-xl border px-3 text-sm font-normal ${discountNeedsNote ? "border-amber-400 bg-amber-50" : "border-line"}`}
              />
            </label>
          ) : null}
          </div>
        </Panel>

        {anyFree ? (
          <Panel icon="gift" title={t.freeTitle} tone="emerald" badge={<InfoTip text={t.freeInfo} />}>
            <div className="space-y-2 p-4" data-testid="free-panel">
              <label className="block text-xs font-semibold">
                {t.freeReason}
                <select
                  value={freeReason}
                  onChange={(event) => { setFreeReason(event.target.value as FreeReasonCode); setFailure(null); }}
                  className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-sm font-normal"
                >
                  {FREE_REASONS.map((code) => (
                    <option key={code} value={code}>{t.freeReasons[code]}</option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-semibold">
                {t.freeNote}
                <input
                  value={freeNote}
                  maxLength={300}
                  autoComplete="off"
                  onChange={(event) => { setFreeNote(event.target.value); setFailure(null); }}
                  data-testid="free-note-input"
                  className={`mt-1 h-10 w-full rounded-xl border px-3 text-sm font-normal ${freeNeedsNote ? "border-amber-400 bg-amber-50" : "border-line"}`}
                />
              </label>
            </div>
          </Panel>
        ) : null}

        <Panel icon="printer" title={t.printNoteTitle} tone="sky" badge={<InfoTip text={t.printNoteInfo} />}>
          <div className="p-4">
            <textarea
              aria-label={t.printNoteTitle}
              value={printNote}
              maxLength={300}
              rows={3}
              placeholder={t.printNotePlaceholder}
              onChange={(event) => { setPrintNote(event.target.value); setFailure(null); }}
              data-testid="print-note-input"
              className="w-full resize-y rounded-xl border border-line bg-white px-3 py-2 text-sm"
            />
          </div>
        </Panel>

        <Panel icon="receipt" title={t.summary} tone="slate" label={t.total}>
          <div className="space-y-2 p-4">
          <dl className={`space-y-1 text-sm ${updating ? "opacity-50" : ""}`}>
            <div className="flex justify-between"><dt>{t.subtotal}</dt><dd data-testid="subtotal">{quote?.subtotal != null ? yen(quote.subtotal) : "—"}</dd></div>
            {quote?.discountAmount ? (
              <div className="flex justify-between text-emerald-700"><dt>{t.discountLine}</dt><dd data-testid="discount">−{yen(quote.discountAmount)}</dd></div>
            ) : null}
            {(quote?.taxLines ?? []).map((taxLine) => (
              <div key={taxLine.ratePercentage} data-testid="tax-line" className="rounded-lg bg-slate-50 px-2 py-1 text-xs text-slate-600">
                <div className="flex justify-between"><span>{taxLine.ratePercentage}% {t.taxBase}</span><span>{yen(taxLine.taxableIncl - taxLine.taxAmount)}</span></div>
                <div className="flex justify-between"><span>{taxLine.ratePercentage}% {t.tax}</span><span>{yen(taxLine.taxAmount)}</span></div>
              </div>
            ))}
            <div className="mt-1 flex items-baseline justify-between rounded-xl bg-indigo-50 px-3 py-2 text-xl font-bold text-indigo-950">
              <dt>{t.total}</dt><dd data-testid="total">{quote?.total != null ? yen(quote.total) : "—"}</dd>
            </div>
          </dl>
          {(quote?.taxLines ?? []).some((taxLine) => taxLine.ratePercentage === REDUCED_TAX_RATE) ? (
            <p className="text-[11px] text-slate-500">{t.reducedNote}</p>
          ) : null}
          </div>
        </Panel>

        <Panel icon="wallet" title={t.payment} tone="emerald">
          <div className="space-y-3 p-4">
          {edit ? null : (
          <div role="radiogroup" aria-label={t.payment} className={segmentGroup}>
            {([["cash", t.cash, "cash"], ["bank_transfer", t.transfer, "bank"], ...(delivery ? ([["cod", t.codTransfer, "box"]] as const) : [])] as const).map(([value, label, icon]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={method === value}
                onClick={() => { setMethod(value); setFailure(null); }}
                className={segmentButton(method === value)}
              >
                <Icon name={icon} />
                {label}
              </button>
            ))}
          </div>
          )}
          {method === "cod" ? <p className="text-xs text-slate-600">{t.codNote}</p> : null}
          {method === "cash" ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <input
                  aria-label={t.received}
                  inputMode="numeric"
                  value={cashText}
                  placeholder={t.received}
                  onChange={(event) => { setCashText(event.target.value); setFailure(null); }}
                  className="h-10 min-w-0 flex-1 rounded-xl border border-line px-3 text-right"
                />
                <button type="button" disabled={total === null} onClick={() => total !== null && setCashText(String(total))} className={`${buttonClasses("neutral")} disabled:opacity-50`}>
                  {t.exact}
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {[1000, 5000, 10000].map((amount) => (
                  <button key={amount} type="button" onClick={() => setCashText(String(amount))} className={buttonClasses("neutral")}>
                    {yen(amount)}
                  </button>
                ))}
              </div>
              {cash !== null && total !== null ? (
                change !== null ? (
                  <p className="text-lg font-bold text-emerald-700" data-testid="change">{t.change}: {yen(change)}</p>
                ) : (
                  <p role="alert" className="text-sm font-semibold text-red-600">{t.short}: {yen(total - cash)}</p>
                )
              ) : null}
            </div>
          ) : null}

          {failure ? (
            <div role="alert" className="space-y-1 rounded-xl bg-red-50 p-3 text-sm text-red-800">
              <p className="font-semibold">{t.errorTitle}</p>
              <p>{failure.message}</p>
              {failure.shortages?.map((shortage) => (
                <p key={shortage.productId} className="font-mono text-xs">
                  {shortage.sku}: {shortage.requested} → {shortage.available}
                </p>
              ))}
            </div>
          ) : null}

          {blockers.length > 0 ? (
            <div aria-live="polite" data-testid="pay-blockers" className="space-y-1 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-semibold">{t.blocked}</p>
              <ul className="list-disc space-y-0.5 pl-5">
                {blockers.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <button
            type="button"
            disabled={!canPay}
            onClick={() => void pay()}
            className={`${buttonClasses("primary")} w-full justify-center disabled:cursor-not-allowed disabled:opacity-50`}
          >
            <Icon name="check" className="size-5" />
            {edit ? (paying ? t.savingChanges : updating ? t.updating : t.saveChanges) : paying ? t.paying : updating ? t.updating : t.pay}
          </button>
          </div>
        </Panel>
      </aside>
    </div>
    </>
  );
}
