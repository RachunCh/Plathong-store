import "server-only";

import type { PermissionCode } from "@/db/seed/access-data";
import type { NavGroup, NavItem } from "@/components/nav-links";
import { hasPermission, type CurrentUser } from "@/server/auth/session";

type NavDefinition = {
  href: string;
  th: string;
  ja: string;
  en: string;
  // Omit for items every signed-in user may see.
  permission?: PermissionCode;
  // false shows the item as "Soon" until its page exists.
  available: boolean;
  // Help text shown in the info icon next to the page title.
  info?: { th: string; ja: string; en: string };
};

const NAV: NavDefinition[] = [
  {
    href: "/dashboard",
    th: "ภาพรวม",
    ja: "ダッシュボード",
    en: "Dashboard",
    available: true,
    info: {
      th: "ภาพรวมของร้าน สินค้าที่สต็อกใกล้หมดหรือหมดจะแสดงที่นี่ (เฉพาะผู้ที่ปรับสต็อกได้) ส่วนการขายและรายงานจะเพิ่มในภายหลัง",
      ja: "店舗の概要です。在庫が少ない・なくなった商品がここに表示されます（在庫を調整できるユーザーのみ）。販売とレポートは今後追加されます。",
      en: "An overview of the store. Products that are low or out of stock appear here (for users who can adjust stock). Sales and reports will be added later.",
    },
  },
  {
    href: "/pos",
    th: "ขายหน้าร้าน",
    ja: "店頭販売",
    en: "POS",
    permission: "sale.create",
    available: true,
    info: {
      th: "สแกนบาร์โค้ดหรือค้นหาสินค้าเพื่อใส่ตะกร้า (พิมพ์ชื่อเซ็ตเพื่อขายเป็นเซ็ต) เลือกลูกค้า (ถ้ามี) เพื่อใช้ราคากลุ่ม ใส่ส่วนลด รับเงินสดพร้อมคำนวณเงินทอน หรือบันทึกการโอนเงิน ขายเกินสต็อกไม่ได้ ราคาและภาษีคำนวณที่เซิร์ฟเวอร์",
      ja: "バーコードをスキャン、または商品を検索してカートに入れます（セット名を入力するとセットで販売できます）。顧客を選ぶとグループ価格が適用されます。割引、現金（お釣り計算）、銀行振込に対応。在庫を超える販売はできません。価格と税はサーバーで計算されます。",
      en: "Scan or search products into the cart (type a set's name to sell the set). Pick a customer (optional) for their group prices, add a discount, take cash with change, or record a bank transfer. Selling more than the stock is not possible. Prices and tax are worked out on the server.",
    },
  },
  {
    href: "/sales",
    th: "รายการขาย",
    ja: "販売履歴",
    en: "Sales",
    permission: "sale.view",
    available: true,
    info: {
      th: "ประวัติการขายทั้งหมด ค้นหาด้วยเลขที่ใบเสร็จ ชื่อลูกค้า หรือเลขพัสดุ กรองตามวันที่ (เวลาญี่ปุ่น) วิธีชำระ และสถานะการจัดส่ง เปิดใบเสร็จหรือใบส่งของเพื่อพิมพ์ซ้ำ และอัปเดตเลขพัสดุและสถานะของงานจัดส่งได้ที่นี่",
      ja: "すべての販売履歴です。レシート番号・顧客名・お問い合わせ番号で検索し、日付（日本時間）・支払方法・配送状況で絞り込めます。レシートや納品書の再印刷、配送のお問い合わせ番号と状況の更新もここから行います。",
      en: "Every sale. Search by receipt number, customer name or tracking number; filter by date (Japan time), payment and delivery status. Reopen a receipt or delivery note to print it again, and update the tracking number and status of deliveries here.",
    },
  },
  {
    href: "/reports/sales",
    th: "รายงานการขาย",
    ja: "売上レポート",
    en: "Sales Report",
    permission: "report.sales",
    available: true,
    info: {
      th: "สรุปยอดขายตามช่วงวันที่ (เวลาญี่ปุ่น) แยกรายวัน วิธีชำระ อัตราภาษี รับที่ร้าน/จัดส่ง และสินค้าขายดี ไม่รวมบิลที่ยกเลิก ดาวน์โหลดเป็น CSV สำหรับบัญชีได้ ไม่มีข้อมูลต้นทุนหรือกำไร",
      ja: "期間（日本時間）ごとの売上を、日別・支払方法別・税率別・受取方法別・売れ筋商品で表示します。取消した販売は含みません。経理用にCSVをダウンロードできます。原価や利益は含まれません。",
      en: "Sales for a period (Japan time) by day, payment method, tax rate, pickup / delivery and top products. Cancelled sales are left out. Download a CSV for the accountant. No cost or profit figures.",
    },
  },
  {
    href: "/reports/products",
    th: "ยอดขายตามสินค้า",
    ja: "商品別売上",
    en: "Sales by Product",
    permission: "report.sales",
    available: true,
    info: {
      th: "ดูว่าสินค้าแต่ละชิ้นขายได้กี่ชิ้น (หรือกี่กก.) ในช่วงวันที่ที่เลือก (เวลาญี่ปุ่น) แยกจำนวนที่แจกฟรี ขายเป็นแพ็ค และขายในเซ็ต เรียงตามจำนวนหรือยอดขายได้ ค้นหาสินค้าเพื่อดูเฉพาะชิ้นนั้นพร้อมยอดรายวัน ไม่รวมบิลที่ยกเลิก ดาวน์โหลด CSV ได้ ไม่มีข้อมูลต้นทุนหรือกำไร",
      ja: "選んだ期間（日本時間）に、商品ごとに何個（または何kg）売れたかを表示します。無償・パック販売・セット内の数量も分けて表示し、数量順・売上順に並べ替えられます。商品を検索して1つの商品だけの日別の数量も確認できます。取消した販売は含みません。CSVをダウンロードできます。原価や利益は含まれません。",
      en: "How many of each product were sold (pieces, or kg) in the chosen period (Japan time), with the part given away free, sold as packs and sold in sets. Sort by quantity or sales; search a product to see only it with its daily figures. Cancelled sales are left out. Download a CSV. No cost or profit figures.",
    },
  },
  {
    href: "/reports/manufacturer",
    th: "สินค้าเพื่อนำไปผลิต",
    ja: "メーカー提供",
    en: "For the Manufacturer",
    permission: "report.sales",
    available: true,
    info: {
      th: "ดูว่าในช่วงวันที่ที่เลือก (เวลาญี่ปุ่น) มีออเดอร์ที่เลือกเหตุผล \"เพื่อนำไปผลิต\" กี่ออเดอร์ มีสินค้ากี่ชนิด และแต่ละชนิดกี่ชิ้น (หรือกี่กก.) พร้อมรายการออเดอร์และหมายเหตุ ไม่รวมบิลที่ยกเลิก ดาวน์โหลด CSV ได้ ไม่มีข้อมูลต้นทุน",
      ja: "選んだ期間（日本時間）に、理由「メーカー提供」で作った注文の数、商品の種類、商品ごとの数量（個またはkg）を表示します。注文一覧とメモも確認できます。取消した販売は含みません。CSVをダウンロードできます。原価は含まれません。",
      en: "In the chosen period (Japan time): how many orders were made with the reason \"for the manufacturer\", how many different products went out and how many of each (pieces, or kg), with the list of orders and their notes. Cancelled sales are left out. Download a CSV. No cost figures.",
    },
  },
  {
    href: "/reports/profit",
    th: "รายงานกำไร",
    ja: "利益レポート",
    en: "Profit Report",
    permission: "report.profit",
    available: true,
    info: {
      th: "เฉพาะเจ้าของเท่านั้น ใช้ราคาทุนของสินค้า ณ วันที่ขาย กำไรก่อนภาษีและรวมภาษี แยกรายวันและรายสินค้า สินค้าที่ไม่มีราคาทุนจะไม่ถูกนับ และค่าจัดส่งไม่รวมในกำไร",
      ja: "オーナー専用です。販売時点の原価で計算し、税抜・税込の利益を日別・商品別に表示します。原価のない商品は集計に含まれず、配送料金は利益に含みません。",
      en: "Owner only. Uses each product's cost price as it was when sold. Profit before tax and tax-included, by day and by product. Products with no cost price are not counted, and delivery charges are not part of the profit.",
    },
  },
  {
    href: "/products",
    th: "สินค้า",
    ja: "商品",
    en: "Products",
    permission: "product.view",
    available: true,
    info: {
      th: "ราคาทุกรายการเป็นราคารวมภาษี แต่ละสินค้ามีราคามาตรฐาน และตั้งราคาพิเศษให้แต่ละกลุ่มลูกค้าได้ (ถ้าไม่ตั้ง จะใช้ราคามาตรฐาน) พิมพ์ในช่องค้นหาเพื่อดูคำแนะนำ",
      ja: "価格はすべて税込です。各商品に標準価格があり、顧客グループごとに特別価格を設定できます（未設定は標準価格）。検索欄に入力すると候補が表示されます。",
      en: "All prices include tax. Each product has a standard price and an optional special price per customer group (empty means the standard price). Type in the search box to see suggestions.",
    },
  },
  {
    href: "/stock/receive",
    th: "รับสินค้าเข้า",
    ja: "入庫",
    en: "Receive Stock",
    permission: "inventory.adjust",
    available: true,
    info: {
      th: "เพิ่มสต็อกของสินค้าหลายรายการพร้อมกัน (สูงสุด 500 รายการ) ค้นหาหรือสแกนสินค้า ใส่จำนวนที่รับเข้า ระบบจะบวกเข้ากับสต็อกปัจจุบันและบันทึกประวัติสต็อกของแต่ละสินค้า ถ้ามีรายการผิดไม่มีอะไรถูกบันทึกเลย",
      ja: "複数の商品の在庫をまとめて増やします（最大500商品）。商品を検索またはスキャンし、入庫数を入力すると、現在の在庫に加算され、商品ごとに在庫履歴が残ります。1つでも誤りがあると何も保存されません。",
      en: "Add stock to several products at once (up to 500). Search or scan products and type the quantity received; it is added to the current stock and written to each product's stock history. If anything is wrong, nothing is saved.",
    },
  },
  {
    href: "/categories",
    th: "หมวดหมู่สินค้า",
    ja: "商品カテゴリ",
    en: "Categories",
    permission: "product.manage",
    available: true,
    info: {
      th: "หมวดหมู่เป็นรายการเดียว (ไม่ซ้อนกัน) ชื่อไทยและญี่ปุ่นต้องไม่ซ้ำ ปิดใช้งานแทนการลบ เพื่อให้สินค้าเดิมยังอยู่",
      ja: "カテゴリは1階層です。タイ語名・日本語名は重複できません。削除ではなく無効にすると、既存の商品はそのまま残ります。",
      en: "A flat list (no nesting). Thai and Japanese names must be unique. Deactivate instead of deleting so existing products keep their category.",
    },
  },
  {
    href: "/sets",
    th: "เซ็ตสินค้า",
    ja: "セット商品",
    en: "Product Sets",
    permission: "product.manage",
    available: true,
    info: {
      th: "เซ็ตคือสินค้าหลายอย่างที่ขายรวมกันในราคาพิเศษ เลือกสินค้า ใส่จำนวนในเซ็ต (ค่าเริ่มต้น 1) และราคาของสินค้าแต่ละชิ้นในเซ็ต (รวมภาษี) ไม่มีวันหมดอายุและไม่มีราคากลุ่มลูกค้า ใช้สวิตช์เปิด/ปิดแทนการลบ พนักงานหน้าร้านพิมพ์ชื่อเซ็ตในช่องค้นหาเพื่อขาย ระบบตัดสต็อกและคิดภาษีของสินค้าแต่ละชิ้นตามปกติ",
      ja: "セットとは、複数の商品を特別価格でまとめて販売するものです。商品を選び、セット内の数量（初期値1）と、セット内での各商品の価格（税込）を入力します。有効期限やグループ価格はなく、削除ではなく有効/無効で切り替えます。レジではセット名を検索して販売します。在庫と税は商品ごとに通常どおり処理されます。",
      en: "A set is several products sold together at special prices. Choose the products, the quantity of each in the set (default 1) and its tax-included price inside the set. There is no expiry and no group price; switch a set on or off instead of deleting it. At the register staff type the set's name into the search box. Stock and tax are handled per product as usual.",
    },
  },
  {
    href: "/pack-names",
    th: "หน่วยสินค้า",
    ja: "パック名",
    en: "Pack Names",
    permission: "product.manage",
    available: true,
    info: {
      th: "รายการหน่วยสินค้าที่ใช้เลือกในฟอร์มสินค้า เช่น กล่อง โหล ถุง ชื่อไทยและญี่ปุ่นต้องไม่ซ้ำ ลากเพื่อเรียงลำดับ ปิดใช้งานแทนการลบ สินค้าที่ใช้ชื่อนี้อยู่ยังคงใช้ต่อได้",
      ja: "商品フォームで選ぶパック名（箱・ダース・袋など）の一覧です。タイ語名・日本語名は重複できません。ドラッグで並べ替え、削除ではなく無効にします。すでに使っている商品はそのまま使えます。",
      en: "The names a pack can have on the product form, such as Box, Dozen or Bag. Thai and Japanese names must be unique. Drag to reorder; deactivate instead of deleting. Products already using a name keep it.",
    },
  },
  {
    href: "/customers",
    th: "ลูกค้า",
    ja: "顧客",
    en: "Customers",
    permission: "customer.view",
    available: true,
    info: {
      th: "ลูกค้าแต่ละคนอยู่ในกลุ่มลูกค้าหนึ่งกลุ่ม เพื่อใช้ราคาพิเศษของกลุ่มนั้น ค้นหาด้วยชื่อหรือเบอร์โทร ปิดใช้งานแทนการลบ ลูกค้าทั่วไปที่ไม่ให้ข้อมูลไม่ต้องลงทะเบียน",
      ja: "顧客は1つの顧客グループに所属し、そのグループの特別価格が適用されます。名前または電話番号で検索できます。削除ではなく無効にします。情報を提供しない一般のお客様は登録不要です。",
      en: "Each customer belongs to one customer group and gets that group's special prices. Search by name or phone. Deactivate instead of deleting. Walk-in guests who give no details don't need a profile.",
    },
  },
  {
    href: "/customer-groups",
    th: "กลุ่มลูกค้า",
    ja: "顧客グループ",
    en: "Customer Groups",
    permission: "customer_group.manage",
    available: true,
    info: {
      th: "สร้างกลุ่มลูกค้าได้ตามต้องการ แต่ละกลุ่มมีสิทธิพิเศษเพียงอย่างเดียวคือราคาพิเศษที่ตั้งไว้ในแต่ละสินค้า ลูกค้าหนึ่งคนอยู่ได้หนึ่งกลุ่ม ส่วนลูกค้าทั่วไป (ไม่มีโปรไฟล์) ใช้ราคามาตรฐาน",
      ja: "顧客グループは自由に作成できます。グループの特典は、商品ごとに設定する特別価格のみです。顧客は1つのグループに所属し、顧客登録のないゲストは標準価格になります。",
      en: "Create groups as you need. A group's only privilege is the special price set on each product. A customer belongs to one group; guests without a profile pay the standard price.",
    },
  },
  {
    href: "/tax-rates",
    th: "อัตราภาษี",
    ja: "税率",
    en: "Tax Rates",
    permission: "tax.manage",
    available: true,
    info: {
      th: "ราคาสินค้าทั้งหมดเป็นราคารวมภาษีแล้ว ระบบแยกภาษีออกจากราคาตามอัตราของสินค้าแต่ละชิ้น เมื่อมีสินค้าใช้อัตราใดอยู่ จะเปลี่ยนตัวเลขอัตรานั้นไม่ได้ ให้สร้างอัตราใหม่แทน",
      ja: "すべての商品価格は税込です。税額は商品ごとの税率で価格から算出されます。商品で使用中の税率は数値を変更できないため、新しい税率を作成してください。",
      en: "All prices are tax-included; tax is extracted per product's rate. A rate used by products can't change its percentage — create a new rate instead.",
    },
  },
  {
    href: "/users",
    th: "ผู้ใช้งาน",
    ja: "ユーザー",
    en: "Users",
    permission: "user.manage",
    available: true,
    info: {
      th: "สร้างบัญชีพนักงานและกำหนดบทบาท (เจ้าของ ผู้ดูแล พนักงาน) เจ้าของจัดการได้ทุกบัญชี ผู้ดูแลจัดการได้เฉพาะพนักงาน และมองไม่เห็นบัญชีเจ้าของ ปิดใช้งานแทนการลบ และต้องมีเจ้าของที่ใช้งานอยู่อย่างน้อย 1 คน",
      ja: "スタッフのアカウントを作成し、役割（オーナー・管理者・スタッフ）を設定します。オーナーはすべて、管理者はスタッフのみ管理でき、オーナーのアカウントは管理者には表示されません。削除ではなく無効にします。有効なオーナーが最低1人必要です。",
      en: "Create staff accounts and set roles (Owner, Admin, Staff). Owners manage everyone; Admins manage Staff only and can't see Owner accounts. Deactivate instead of deleting. There must always be one active Owner.",
    },
  },
  {
    href: "/settings",
    th: "ข้อมูลร้าน",
    ja: "店舗情報",
    en: "Store Details",
    permission: "settings.manage",
    available: true,
    info: {
      th: "ชื่อบริษัท ที่อยู่ เบอร์โทร และเลขทะเบียนผู้ออกใบกำกับภาษี (T-number) ที่พิมพ์บนใบเสร็จและใบส่งของ เฉพาะเจ้าของแก้ไขได้ ถ้ายังไม่มี T-number ให้เว้นว่าง ใบเสร็จจะไม่แสดงบรรทัดนี้",
      ja: "レシートや納品書に印字される会社名・住所・電話番号・適格請求書発行事業者の登録番号（T番号）です。オーナーのみ編集できます。T番号がない場合は空欄にすると、その行は印字されません。",
      en: "The company name, address, phone and Registered Invoice Issuer Number (T-number) printed on receipts and delivery notes. Owner only. With no T-number, leave it empty and receipts leave that line out.",
    },
  },
  {
    href: "/roles",
    th: "บทบาทและสิทธิ์",
    ja: "ロールと権限",
    en: "Roles & Permissions",
    permission: "role.manage",
    available: true,
    info: {
      th: "ติ๊กเลือกว่าผู้ดูแลและพนักงานทำอะไรได้บ้าง มีผลทันทีที่บันทึก เจ้าของมีทุกสิทธิ์เสมอ ฟีเจอร์หรือหน้าใหม่ที่เพิ่มเข้ามาจะเพิ่มสิทธิ์ของตัวเองที่นี่โดยอัตโนมัติ พร้อมค่าเริ่มต้น และสิทธิ์จัดการบทบาทให้ได้เฉพาะเจ้าของ",
      ja: "管理者とスタッフにできることをチェックで設定します。保存するとすぐに反映されます。オーナーは常にすべての権限を持ちます。新しい機能やページの権限は初期値つきでここに自動的に追加されます。ロール管理の権限はオーナーのみです。",
      en: "Tick what Admin and Staff may do; it applies as soon as you save. The Owner always has everything. A new feature or page adds its own permission here automatically with a default, and managing roles stays Owner-only.",
    },
  },
  {
    href: "/audit",
    th: "บันทึกการตรวจสอบ",
    ja: "監査ログ",
    en: "Audit Log",
    permission: "audit.view",
    available: true,
    info: {
      th: "บันทึกว่าใครทำอะไรเมื่อไร เช่น เข้าสู่ระบบ แก้ไขสินค้า ปรับสต็อก ดูได้อย่างเดียว แก้ไขหรือลบไม่ได้ เวลาเป็นเวลาญี่ปุ่น กดที่ \"รายละเอียด\" เพื่อดูค่าก่อนและหลังเปลี่ยน",
      ja: "いつ・誰が・何をしたか（ログイン、商品の編集、在庫調整など）の記録です。閲覧のみで、編集・削除はできません。時刻は日本時間です。「詳細」を開くと変更前後の値が見られます。",
      en: "A record of who did what and when (sign-ins, product edits, stock changes ...). Read-only: entries can't be edited or deleted. Times are Japan time. Open Details to see the values before and after.",
    },
  },
];

// Menu items are filtered by permission on the server, so restricted entries
// are never sent to the browser. Pages must still check permissions themselves.
// `badges` maps a menu path to a count shown next to it.
// The menu is grouped: Dashboard, POS and Sales stand alone at the top (most used), the rest sit in a few
// sections that can be folded. The order here is the order in the menu.
const GROUPS = [
  { id: "products", th: "สินค้า", ja: "商品", en: "Products", items: ["/products", "/sets", "/stock/receive", "/categories", "/pack-names"] },
  { id: "customers", th: "ลูกค้า", ja: "顧客", en: "Customers", items: ["/customers", "/customer-groups"] },
  { id: "reports", th: "รายงาน", ja: "レポート", en: "Reports", items: ["/reports/sales", "/reports/products", "/reports/manufacturer", "/reports/profit"] },
  { id: "system", th: "ตั้งค่าระบบ", ja: "システム設定", en: "Settings", items: ["/tax-rates", "/settings", "/users", "/roles", "/audit"] },
] as const;
const TOP = ["/dashboard", "/pos", "/sales"];
const ORDER = [...TOP, ...GROUPS.flatMap((group) => group.items)];
const groupOf = new Map<string, string>(GROUPS.flatMap((group) => group.items.map((href) => [href, group.id] as const)));

export function getNavGroups(user: CurrentUser): NavGroup[] {
  return GROUPS.map((group) => ({ id: group.id, label: user.preferredLanguage === "th" ? group.th : group.ja, labelEn: group.en }));
}

export function getNavItems(
  user: CurrentUser,
  badges: Record<string, number> = {},
): NavItem[] {
  const position = (href: string) => {
    const at = ORDER.indexOf(href);
    return at < 0 ? ORDER.length : at;
  };
  return NAV.filter(
    (item) => !item.permission || hasPermission(user, item.permission),
  ).sort((a, b) => position(a.href) - position(b.href)).map((item) => ({
    href: item.href,
    group: groupOf.get(item.href) ?? null,
    label: user.preferredLanguage === "th" ? item.th : item.ja,
    labelEn: item.en,
    available: item.available,
    badge: badges[item.href],
    info: item.info
      ? { text: item.info[user.preferredLanguage], textEn: item.info.en }
      : undefined,
  }));
}
