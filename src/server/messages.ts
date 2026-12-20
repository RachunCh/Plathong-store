import "server-only";

import type { Lang } from "@/lib/language";

type Message = { th: string; ja: string; en: string };

// The user's language (Thai or Japanese) first, English always second.
export const MESSAGES = {
  required: {
    th: "กรุณากรอกข้อมูล",
    ja: "入力してください",
    en: "This field is required",
  },
  too_long: {
    th: "ข้อความยาวเกินไป",
    ja: "文字数が多すぎます",
    en: "Too long",
  },
  invalid_rate: {
    th: "กรอกอัตราภาษี 0-100 (ทศนิยมไม่เกิน 2 ตำแหน่ง)",
    ja: "税率は0〜100（小数点以下2桁まで）で入力してください",
    en: "Enter a rate from 0 to 100 (up to 2 decimals)",
  },
  duplicate_rate: {
    th: "มีอัตราภาษีนี้อยู่แล้ว",
    ja: "この税率はすでに登録されています",
    en: "This tax rate already exists",
  },
  default_rate_inactive: {
    th: "อัตราภาษีค่าเริ่มต้นต้องเปิดใช้งานอยู่ กรุณาเลือกอัตราอื่นเป็นค่าเริ่มต้นก่อนปิดใช้งานอัตรานี้",
    ja: "デフォルトの税率は有効である必要があります。この税率を無効にする前に、別の税率をデフォルトに選んでください",
    en: "The default tax rate must be active. Choose another default before deactivating this rate.",
  },
  rate_locked: {
    th: "เปลี่ยนอัตราไม่ได้ เพราะมีสินค้าใช้งานอยู่ กรุณาสร้างอัตราใหม่",
    ja: "商品で使用中のため税率は変更できません。新しい税率を作成してください",
    en: "The rate can't be changed because products use it. Create a new rate instead.",
  },
  duplicate_name: {
    th: "มีชื่อนี้อยู่แล้ว",
    ja: "この名前はすでに存在します",
    en: "This name already exists",
  },
  has_customers: {
    th: "ลบไม่ได้ เพราะยังมีลูกค้าอยู่ในกลุ่มนี้",
    ja: "顧客が所属しているため削除できません",
    en: "Can't delete: customers still belong to this group",
  },
  not_found: {
    th: "ไม่พบข้อมูล (อาจถูกลบไปแล้ว)",
    ja: "データが見つかりません（削除された可能性があります）",
    en: "Not found (it may have been deleted)",
  },
  no_permission: {
    th: "คุณไม่มีสิทธิ์ดำเนินการนี้",
    ja: "この操作を行う権限がありません",
    en: "You don't have permission to do this",
  },
  invalid_input: {
    th: "ข้อมูลไม่ถูกต้อง",
    ja: "入力内容が正しくありません",
    en: "Invalid input",
  },
  duplicate_sku: {
    th: "มีรหัสสินค้า (SKU) นี้อยู่แล้ว",
    ja: "このSKUはすでに登録されています",
    en: "This SKU already exists",
  },
  duplicate_barcode: {
    th: "มีบาร์โค้ดนี้อยู่แล้ว",
    ja: "このバーコードはすでに登録されています",
    en: "This barcode already exists",
  },
  invalid_sku: {
    th: "SKU ห้ามมีช่องว่าง (ใช้ตัวอักษร ตัวเลข - _ . /)",
    ja: "SKUに空白は使えません（英数字と - _ . /）",
    en: "SKU can't contain spaces (letters, numbers and - _ . / only)",
  },
  invalid_barcode: {
    th: "บาร์โค้ดใช้ได้เฉพาะตัวอักษรและตัวเลข",
    ja: "バーコードは英数字のみ使用できます",
    en: "Barcode can contain letters and numbers only",
  },
  invalid_price: {
    th: "ราคาต้องเป็นเยนเต็มหน่วย และมากกว่า ¥0",
    ja: "価格は0円より大きい整数で入力してください",
    en: "Price must be a whole yen amount above ¥0",
  },
  invalid_quantity: {
    th: "จำนวนต้องเป็นเลขจำนวนเต็ม 0 ขึ้นไป",
    ja: "数量は0以上の整数で入力してください",
    en: "Quantity must be a whole number, 0 or more",
  },
  invalid_image: {
    th: "รูปภาพต้องเป็นไฟล์ JPG, PNG หรือ WebP",
    ja: "画像はJPG・PNG・WebPのみ使用できます",
    en: "The photo must be a JPG, PNG or WebP file",
  },
  image_too_large: {
    th: "รูปภาพใหญ่เกิน 2 MB",
    ja: "画像のサイズが2MBを超えています",
    en: "The photo is larger than 2 MB",
  },
  image_upload_failed: {
    th: "อัปโหลดรูปภาพไม่สำเร็จ กรุณาลองใหม่",
    ja: "画像のアップロードに失敗しました。もう一度お試しください",
    en: "Photo upload failed. Please try again.",
  },
  reset_requested: {
    th: "ถ้าอีเมลนี้มีบัญชีอยู่ ระบบได้ส่งลิงก์ตั้งรหัสผ่านใหม่แล้ว กรุณาตรวจสอบกล่องจดหมาย (รวมถึงจดหมายขยะ) ลิงก์ใช้ได้ในเวลาจำกัด",
    ja: "このメールアドレスのアカウントがある場合、パスワード再設定のリンクを送信しました。受信トレイ（迷惑メールも）をご確認ください。リンクの有効期限は限られています",
    en: "If this email has an account, we've sent a link to set a new password. Check your inbox (and spam). The link is valid for a limited time.",
  },
  reset_link_invalid: {
    th: "ลิงก์ไม่ถูกต้องหรือหมดอายุแล้ว กรุณาขอลิงก์ใหม่",
    ja: "リンクが無効、または期限切れです。新しいリンクをリクエストしてください",
    en: "This link is invalid or has expired. Please request a new one.",
  },
  password_same: {
    th: "รหัสผ่านใหม่ต้องไม่เหมือนรหัสผ่านเดิม",
    ja: "新しいパスワードは現在のパスワードと異なるものにしてください",
    en: "The new password must be different from the old one",
  },
  invalid_email: {
    th: "อีเมลไม่ถูกต้อง",
    ja: "メールアドレスが正しくありません",
    en: "Invalid email address",
  },
  duplicate_email: {
    th: "มีบัญชีที่ใช้อีเมลนี้อยู่แล้ว",
    ja: "このメールアドレスのアカウントはすでに存在します",
    en: "An account with this email already exists",
  },
  password_too_short: {
    th: "รหัสผ่านต้องมีอย่างน้อย 12 ตัวอักษร",
    ja: "パスワードは12文字以上にしてください",
    en: "Password must be at least 12 characters",
  },
  password_mismatch: {
    th: "รหัสผ่านทั้งสองช่องไม่ตรงกัน",
    ja: "パスワードが一致しません",
    en: "The two passwords don't match",
  },
  invalid_role: {
    th: "บทบาทที่เลือกไม่ถูกต้อง",
    ja: "選択した役割が正しくありません",
    en: "The selected role is not valid",
  },
  cannot_manage_user: {
    th: "คุณไม่มีสิทธิ์จัดการผู้ใช้นี้หรือกำหนดบทบาทนี้",
    ja: "このユーザーまたは役割を管理する権限がありません",
    en: "You can't manage this user or assign this role",
  },
  cannot_change_self: {
    th: "เปลี่ยนบทบาทหรือปิดใช้งานบัญชีของตัวเองไม่ได้",
    ja: "自分自身の役割変更や無効化はできません",
    en: "You can't change your own role or deactivate yourself",
  },
  last_owner: {
    th: "ต้องมีเจ้าของ (Owner) ที่ใช้งานอยู่อย่างน้อย 1 คน",
    ja: "有効なオーナーが最低1人必要です",
    en: "There must be at least one active Owner",
  },
  email_failed: {
    th: "ส่งอีเมลลิงก์ตั้งรหัสผ่านไม่สำเร็จ จึงยังไม่ได้สร้างบัญชี กรุณาตรวจสอบอีเมลและการตั้งค่าส่งอีเมล แล้วลองใหม่",
    ja: "パスワード設定リンクのメール送信に失敗したため、アカウントは作成されていません。メールアドレスとメール送信設定を確認して、もう一度お試しください",
    en: "The set-password email couldn't be sent, so the account was not created. Check the email address and mail settings, then try again.",
  },
  current_password_wrong: {
    th: "รหัสผ่านปัจจุบันไม่ถูกต้อง",
    ja: "現在のパスワードが正しくありません",
    en: "The current password is incorrect",
  },
  account_failed: {
    th: "ดำเนินการกับบัญชีไม่สำเร็จ กรุณาลองใหม่",
    ja: "アカウントの処理に失敗しました。もう一度お試しください",
    en: "The account change failed. Please try again.",
  },
  invalid_phone: {
    th: "เบอร์โทรไม่ถูกต้อง (ตัวเลข 8-15 หลัก เว้นวรรคหรือขีดได้)",
    ja: "電話番号が正しくありません（8〜15桁。スペースやハイフンは可）",
    en: "Invalid phone number (8-15 digits; spaces and hyphens are fine)",
  },
  invalid_t_number: {
    th: "เลขทะเบียนผู้ออกใบกำกับภาษีไม่ถูกต้อง ต้องเป็น T ตามด้วยตัวเลข 13 หลัก เช่น T1234567890123",
    ja: "登録番号が正しくありません（T＋13桁の数字、例：T1234567890123）",
    en: "Invalid registration number: T followed by 13 digits, e.g. T1234567890123",
  },
  invalid_postal_code: {
    th: "รหัสไปรษณีย์ไม่ถูกต้อง (7 หลัก เช่น 290-0051)",
    ja: "郵便番号が正しくありません（7桁、例：290-0051）",
    en: "Invalid postal code (7 digits, e.g. 290-0051)",
  },
  duplicate_phone: {
    th: "มีลูกค้าใช้เบอร์โทรนี้อยู่แล้ว",
    ja: "この電話番号の顧客はすでに登録されています",
    en: "A customer with this phone number already exists",
  },
  invalid_group: {
    th: "กลุ่มลูกค้าที่เลือกไม่ถูกต้อง",
    ja: "選択した顧客グループが正しくありません",
    en: "The selected customer group is not valid",
  },
  invalid_pack_contents: {
    th: "จำนวนในแพ็คต้องเป็นเลขจำนวนเต็มตั้งแต่ 2 ขึ้นไป (สินค้าชั่งขายใส่เป็นกก. ทศนิยมไม่เกิน 3 ตำแหน่ง)",
    ja: "パックの入数は2以上の整数で入力してください（計り売り商品はkg、小数点以下3桁まで）",
    en: "Pack contents must be a whole number, 2 or more (for weighed products, kg with up to 3 decimals)",
  },
  invalid_pack_name: {
    th: "หน่วยสินค้าที่เลือกใช้ไม่ได้ กรุณาเลือกใหม่",
    ja: "選択したパック名は使用できません。選び直してください",
    en: "The selected pack name can't be used; pick another",
  },
  invalid_cost: {
    th: "ราคาทุนต้องเป็นเลขจำนวนเต็มตั้งแต่ 0 ขึ้นไป",
    ja: "仕入原価は0以上の整数で入力してください",
    en: "Cost price must be a whole number, 0 or more",
  },
  invalid_stock_quantity: {
    th: "จำนวนต้องเป็นเลขจำนวนเต็ม 1 ขึ้นไป",
    ja: "数量は1以上の整数で入力してください",
    en: "Quantity must be a whole number, 1 or more",
  },
  whole_quantity_only: {
    th: "สินค้านี้ไม่ได้ขายตามน้ำหนัก จำนวนต้องเป็นเลขจำนวนเต็ม",
    ja: "この商品は計り売りではないため、数量は整数で入力してください",
    en: "This product isn't sold by weight, so the quantity must be a whole number",
  },
  weight_has_decimal_stock: {
    th: "เปลี่ยนเป็นสินค้าที่ไม่ขายตามน้ำหนักไม่ได้ เพราะสต็อกปัจจุบันมีเศษทศนิยม ให้ปรับสต็อกเป็นจำนวนเต็มก่อน",
    ja: "現在の在庫に小数があるため、計り売りを解除できません。先に在庫を整数に調整してください",
    en: "Can't turn off sold by weight while the stock has decimals; adjust the stock to a whole number first",
  },
  stock_too_large: {
    th: "จำนวนสต็อกรวมมากเกินไป",
    ja: "在庫の合計数が大きすぎます",
    en: "The total stock would be too large",
  },
  note_required: {
    th: "กรุณาระบุเหตุผลในการปรับสต็อก",
    ja: "在庫調整の理由を入力してください",
    en: "Enter a reason for the adjustment",
  },
  same_quantity: {
    th: "จำนวนที่นับได้เท่ากับสต็อกปัจจุบัน ไม่มีอะไรต้องปรับ",
    ja: "数えた数量が現在の在庫と同じです。調整は不要です",
    en: "The counted quantity equals the current stock, so nothing to adjust",
  },
  receive_too_many: {
    th: "รับสินค้าเข้าได้ครั้งละไม่เกิน 500 รายการ",
    ja: "一度に入庫できるのは500商品までです",
    en: "You can receive up to 500 products at a time",
  },
  receive_empty: {
    th: "ยังไม่ได้เลือกสินค้า",
    ja: "商品が選ばれていません",
    en: "No products chosen yet",
  },
  receive_duplicate: {
    th: "มีสินค้าซ้ำในรายการ",
    ja: "同じ商品が重複しています",
    en: "The same product is in the list twice",
  },
  stock_recorded: {
    th: "บันทึกการเคลื่อนไหวสต็อกแล้ว",
    ja: "在庫の動きを記録しました",
    en: "Stock movement recorded",
  },
  invalid_reference: {
    th: "หมวดหมู่หรืออัตราภาษีที่เลือกไม่ถูกต้อง",
    ja: "選択したカテゴリまたは税率が正しくありません",
    en: "The selected category or tax rate is not valid",
  },
  import_no_file: {
    th: "กรุณาเลือกไฟล์ก่อน",
    ja: "ファイルを選択してください",
    en: "Choose a file first",
  },
  import_file_too_big: {
    th: "ไฟล์ใหญ่เกินไป (ไม่เกิน 2 MB)",
    ja: "ファイルが大きすぎます（2MBまで）",
    en: "The file is too big (2 MB at most)",
  },
  import_file_type: {
    th: "รองรับเฉพาะไฟล์ Excel (.xlsx) หรือ CSV (.csv)",
    ja: "Excel（.xlsx）またはCSV（.csv）ファイルのみ対応しています",
    en: "Only Excel (.xlsx) or CSV (.csv) files are supported",
  },
  import_file_unreadable: {
    th: "อ่านไฟล์ไม่ได้ ไฟล์อาจเสียหาย",
    ja: "ファイルを読み取れません。壊れている可能性があります",
    en: "The file can't be read; it may be damaged",
  },
  import_empty: {
    th: "ไม่พบแถวข้อมูลในไฟล์",
    ja: "ファイルにデータ行がありません",
    en: "The file has no data rows",
  },
  import_too_many_rows: {
    th: "แถวมากเกินไป (ไม่เกิน 3,000 แถวต่อไฟล์)",
    ja: "行数が多すぎます（1ファイル3,000行まで）",
    en: "Too many rows (3,000 at most per file)",
  },
  import_missing_columns: {
    th: "ไม่พบหัวคอลัมน์ที่จำเป็น: SKU (หรือ Barcode), Type และ Quantity",
    ja: "必要な列が見つかりません：SKU（またはBarcode）、Type、Quantity",
    en: "Required columns not found: SKU (or Barcode), Type and Quantity",
  },
  import_has_errors: {
    th: "ไฟล์ยังมีแถวที่ผิด จึงยังไม่ได้นำเข้า กรุณาแก้ไฟล์แล้วอัปโหลดใหม่",
    ja: "エラーのある行があるため、取り込みませんでした。ファイルを修正して、もう一度アップロードしてください",
    en: "The file still has problems, so nothing was imported. Fix the file and upload it again.",
  },
  import_nothing_to_do: {
    th: "ไม่มีแถวที่สร้างสินค้าหรือเปลี่ยนสต็อก",
    ja: "商品を作成する行、または在庫を変更する行がありません",
    en: "No row creates a product or changes the stock",
  },
  import_done: {
    th: "นำเข้าเสร็จแล้ว",
    ja: "取り込みが完了しました",
    en: "Import finished",
  },
  row_no_product_key: {
    th: "ไม่มี SKU หรือบาร์โค้ด",
    ja: "SKUまたはバーコードがありません",
    en: "No SKU or barcode",
  },
  row_unknown_product: {
    th: "ไม่พบสินค้านี้ (ถ้าจะสร้างสินค้าใหม่ ให้กรอกชื่อและราคา)",
    ja: "該当する商品がありません（新規作成する場合は、商品名と価格を入力してください）",
    en: "No product found (to create a new product, fill in its names and price)",
  },
  row_sku_taken: {
    th: "SKU นี้เป็นของสินค้าอื่นอยู่แล้ว (ชื่อหรือราคาในไฟล์ไม่ตรงกับสินค้านั้น) ไฟล์นี้ไม่แก้ไขสินค้าเดิม ถ้าต้องการสร้างสินค้าใหม่ให้ใช้ SKU ใหม่ ถ้าต้องการเปลี่ยนเฉพาะสต็อกให้เว้นชื่อและราคาว่าง",
    ja: "このSKUはすでに別の商品に使われています（ファイルの商品名または価格が一致しません）。このファイルは既存商品を変更しません。新規作成は新しいSKUで、在庫のみ変更する場合は商品名と価格を空欄にしてください",
    en: "This SKU already belongs to a different product (the name or price in the file doesn't match it). This file never changes an existing product: use a new SKU to create a new product, or leave the name and price empty to change only the stock.",
  },
  row_cost_required: {
    th: "สินค้าใหม่ต้องมีราคาทุน (ใส่ 0 ได้ถ้าเป็นของแถม)",
    ja: "新しい商品には仕入原価が必要です（景品などは0）",
    en: "A new product needs a cost price (0 is fine for gifts)",
  },
  row_names_required: {
    th: "สินค้าใหม่ต้องมีทั้งชื่อภาษาไทยและภาษาญี่ปุ่น",
    ja: "新しい商品にはタイ語名と日本語名の両方が必要です",
    en: "A new product needs both the Thai and the Japanese name",
  },
  row_tax_rate_unknown: {
    th: "ไม่พบอัตราภาษีนี้ในระบบ (ใช้อัตราที่เปิดใช้งานอยู่ เช่น 8 หรือ 10) หรือยังไม่ได้ตั้งอัตราเริ่มต้น",
    ja: "この税率は登録されていません（有効な税率、例：8 または 10）。または標準税率が未設定です",
    en: "This tax rate isn't set up (use an active rate such as 8 or 10), or there is no default rate",
  },
  row_pack_name_required: {
    th: "ต้องระบุหน่วยสินค้าของแพ็ค (ถ้ากรอกข้อมูลแพ็ค)",
    ja: "パックの情報を入力する場合はパック名が必要です",
    en: "A pack needs its name (the pack columns are only half filled in)",
  },
  row_pack_name_unknown: {
    th: "ไม่พบหน่วยสินค้านี้ (ต้องตรงกับชื่อไทยหรือญี่ปุ่นของหน่วยสินค้าที่เปิดใช้งาน)",
    ja: "そのパック名はありません（有効なパック名の日本語名またはタイ語名と一致させてください）",
    en: "No such pack name (it must match the Thai or Japanese name of an active pack name)",
  },
  row_category_unknown: {
    th: "ไม่พบหมวดหมู่นี้ (ต้องตรงกับชื่อไทยหรือญี่ปุ่นของหมวดหมู่ที่มีอยู่)",
    ja: "このカテゴリはありません（既存カテゴリのタイ語名または日本語名と一致させてください）",
    en: "No such category (it must match the Thai or Japanese name of an existing category)",
  },
  row_flag_invalid: {
    th: "ขายตามน้ำหนัก ต้องเป็น yes หรือ no (หรือเว้นว่าง)",
    ja: "計り売りは yes または no（または空欄）にしてください",
    en: "Sold by weight must be yes or no (or empty)",
  },
  import_conflict: {
    th: "ข้อมูลเปลี่ยนระหว่างนำเข้า (มีคนเพิ่มสินค้าที่ซ้ำกัน) จึงยังไม่ได้นำเข้า กรุณาตรวจสอบไฟล์อีกครั้ง",
    ja: "取り込み中にデータが変更されたため（同じ商品が追加されました）、取り込みませんでした。もう一度ファイルを確認してください",
    en: "The data changed while importing (the same product was added), so nothing was imported. Check the file again.",
  },
  row_duplicate: {
    th: "สินค้านี้ซ้ำในไฟล์ (ใช้ได้แถวเดียวต่อสินค้า)",
    ja: "この商品がファイル内で重複しています（1商品につき1行）",
    en: "This product appears twice in the file (one row per product)",
  },
  row_type_invalid: {
    th: "ประเภทต้องเป็น in (รับเข้า) หรือ count (นับสต็อก)",
    ja: "種別は in（入庫）または count（棚卸）にしてください",
    en: "Type must be in (stock in) or count (counted quantity)",
  },
  row_unchanged: {
    th: "จำนวนเท่าสต็อกปัจจุบัน จะข้ามแถวนี้",
    ja: "現在の在庫と同じため、この行はスキップされます",
    en: "Same as the current stock; this row is skipped",
  },
  price_update_missing_sku: {
    th: "ไม่พบหัวคอลัมน์ SKU ในไฟล์ (ใช้ไฟล์ที่ส่งออกจากหน้านี้)",
    ja: "SKU列が見つかりません（この画面から書き出したファイルを使ってください）",
    en: "The SKU column was not found (use the file exported from this page)",
  },
  price_update_no_columns: {
    th: "ไฟล์นี้ไม่มีคอลัมน์ราคาหรือภาษีที่แก้ไขได้",
    ja: "このファイルには、変更できる価格・税率の列がありません",
    en: "This file has no price or tax column to change",
  },
  price_update_no_pack: {
    th: "สินค้านี้ไม่มีแพ็ค จึงใส่ราคาแพ็คไม่ได้",
    ja: "この商品にはパックがないため、パック価格は設定できません",
    en: "This product has no pack, so it can't have a pack price",
  },
  price_update_group_unknown: {
    th: "ไม่พบกลุ่มลูกค้านี้ (ชื่อกลุ่มในหัวคอลัมน์ต้องตรงกับในระบบ)",
    ja: "この顧客グループはありません（列見出しのグループ名をシステムと一致させてください）",
    en: "No such customer group (the group name in the column header must match the system)",
  },
  price_update_cost_denied: {
    th: "คุณไม่มีสิทธิ์แก้ราคาทุน กรุณาลบคอลัมน์ราคาทุนออกจากไฟล์",
    ja: "仕入原価を変更する権限がありません。ファイルから仕入原価の列を削除してください",
    en: "You aren't allowed to change cost prices. Remove the cost column from the file.",
  },
  price_update_tax_denied: {
    th: "คุณไม่มีสิทธิ์เปลี่ยนอัตราภาษีของสินค้า กรุณาลบคอลัมน์อัตราภาษีออกจากไฟล์",
    ja: "商品の税率を変更する権限がありません。ファイルから税率の列を削除してください",
    en: "You aren't allowed to change a product's tax rate. Remove the tax rate column from the file.",
  },
  price_update_unchanged: {
    th: "ราคาเท่าเดิม จะข้ามแถวนี้",
    ja: "価格が同じため、この行はスキップされます",
    en: "Same prices as now; this row is skipped",
  },
  price_update_nothing_to_do: {
    th: "ไม่มีราคาหรือภาษีที่เปลี่ยน",
    ja: "変更される価格・税率がありません",
    en: "No price or tax would change",
  },
  price_update_done: {
    th: "อัปเดตราคาเสร็จแล้ว",
    ja: "価格を更新しました",
    en: "Prices updated",
  },
  sale_empty_cart: {
    th: "ยังไม่มีสินค้าในตะกร้า",
    ja: "カートに商品がありません",
    en: "The cart is empty",
  },
  sale_too_many_lines: {
    th: "รายการสินค้ามากเกินไปในบิลเดียว",
    ja: "1回の販売の商品数が多すぎます",
    en: "Too many different products in one sale",
  },
  sale_invalid_quantity: {
    th: "จำนวนไม่ถูกต้อง (มากกว่า 0 ทศนิยมได้ไม่เกิน 3 ตำแหน่ง)",
    ja: "数量が正しくありません（0より大きく、小数は3桁まで）",
    en: "Invalid quantity (above 0, up to 3 decimals)",
  },
  sale_invalid_price: {
    th: "ราคาสินค้าไม่ถูกต้อง กรุณาตรวจสอบสินค้า",
    ja: "商品の価格が正しくありません。商品を確認してください",
    en: "A product has an invalid price; check the product",
  },
  sale_too_large: {
    th: "ยอดขายสูงเกินกำหนด",
    ja: "販売金額が上限を超えています",
    en: "The sale is above the allowed amount",
  },
  sale_invalid_discount: {
    th: "ส่วนลดไม่ถูกต้อง (จำนวนเต็ม เปอร์เซ็นต์ 1-100)",
    ja: "割引が正しくありません（整数、割合は1〜100）",
    en: "Invalid discount (whole number; percent 1-100)",
  },
  sale_discount_too_large: {
    th: "ส่วนลดมากกว่ายอดสินค้าของอัตราภาษีนั้น",
    ja: "割引額がその税率の商品の合計を超えています",
    en: "A discount is more than the products of its tax rate",
  },
  sale_invalid_parcels: {
    th: "ข้อมูลพัสดุไม่ถูกต้อง (ไม่เกิน 20 กล่อง ค่าส่งเป็นเยนเต็มหน่วย มากกว่า ¥0 และแช่เย็น/แช่แข็งต้องมีค่าบริการเพิ่ม)",
    ja: "荷物の情報が正しくありません（20個まで、送料は0円より大きい整数、冷蔵・冷凍は追加料金が必要）",
    en: "Invalid parcels (up to 20; the delivery fee is a whole yen above ¥0; cool and freeze need an additional fee)",
  },
  sale_discount_reason_required: {
    th: "ส่วนลดต้องระบุเหตุผล กรุณาพิมพ์หมายเหตุ",
    ja: "割引には理由が必要です。メモを入力してください",
    en: "A discount needs a reason; type a note",
  },
  sale_product_missing: {
    th: "ไม่พบสินค้าในตะกร้า (อาจถูกลบไปแล้ว) กรุณาเอาออกจากตะกร้า",
    ja: "カートの商品が見つかりません。カートから外してください",
    en: "A product in the cart no longer exists; remove it from the cart",
  },
  sale_product_inactive: {
    th: "สินค้าในตะกร้าถูกปิดขายแล้ว กรุณาเอาออกจากตะกร้า",
    ja: "カートの商品は販売停止中です。カートから外してください",
    en: "A product in the cart is no longer for sale; remove it from the cart",
  },
  sale_free_reason_required: {
    th: "สินค้าที่ให้ฟรีต้องระบุเหตุผลและพิมพ์หมายเหตุเสมอ",
    ja: "無償の商品には理由の選択とメモの入力が必要です",
    en: "Items given free need a reason and a note",
  },
  sale_pack_missing: {
    th: "แพ็คของสินค้าในตะกร้าถูกเปลี่ยนหรือลบแล้ว กรุณาเอาสินค้านั้นออกแล้วเพิ่มใหม่",
    ja: "カートの商品のパックが変更または削除されました。その商品をカートから外して、もう一度追加してください",
    en: "A pack in the cart was changed or removed; remove that product and add it again",
  },
  sale_set_missing: {
    th: "เซ็ตในตะกร้าถูกลบแล้ว กรุณาเอาเซ็ตนั้นออกจากตะกร้า",
    ja: "カートのセットは削除されました。カートから外してください",
    en: "A set in the cart no longer exists; remove it from the cart",
  },
  sale_set_inactive: {
    th: "เซ็ตในตะกร้าถูกปิดขายแล้ว กรุณาเอาออกจากตะกร้า",
    ja: "カートのセットは販売停止中です。カートから外してください",
    en: "A set in the cart is no longer for sale; remove it from the cart",
  },
  sale_set_unavailable: {
    th: "เซ็ตในตะกร้ามีสินค้าที่ปิดขายหรือเปลี่ยนเป็นสินค้าชั่งน้ำหนักแล้ว กรุณาเอาเซ็ตออกจากตะกร้า",
    ja: "カートのセットに、販売停止または計り売りになった商品があります。セットをカートから外してください",
    en: "A set in the cart holds a product that is no longer for sale (or is now sold by weight); remove the set",
  },
  set_empty: {
    th: "กรุณาเลือกสินค้าอย่างน้อย 1 รายการในเซ็ต",
    ja: "セットに商品を1つ以上選んでください",
    en: "Choose at least one product for the set",
  },
  set_too_many: {
    th: "เซ็ตมีสินค้าได้ไม่เกิน 50 รายการ",
    ja: "セットに入れられる商品は50個までです",
    en: "A set can hold up to 50 products",
  },
  set_duplicate_product: {
    th: "มีสินค้าซ้ำในเซ็ต",
    ja: "同じ商品がセットに重複しています",
    en: "The same product is in the set twice",
  },
  set_product_invalid: {
    th: "สินค้านี้ใส่ในเซ็ตไม่ได้ (ปิดขายอยู่ ชั่งขาย หรือไม่พบ)",
    ja: "この商品はセットに入れられません（販売停止・計り売り・または見つかりません）",
    en: "This product can't be in a set (inactive, sold by weight, or not found)",
  },
  set_invalid_quantity: {
    th: "จำนวนต้องเป็นจำนวนเต็ม 1-99",
    ja: "数量は1〜99の整数で入力してください",
    en: "Quantity must be a whole number from 1 to 99",
  },
  sale_out_of_stock: {
    th: "สต็อกไม่พอ ไม่ได้บันทึกการขาย (จำนวนที่เหลือแสดงด้านล่าง)",
    ja: "在庫が足りないため、販売を保存しませんでした（残数は下記）",
    en: "Not enough stock, so the sale was not saved (what is left is shown below)",
  },
  sale_whole_quantity_only: {
    th: "สินค้านี้ไม่ได้ขายตามน้ำหนัก จำนวนต้องเป็นเลขจำนวนเต็ม",
    ja: "この商品は計り売りではないため、数量は整数にしてください",
    en: "This product isn't sold by weight, so the quantity must be a whole number",
  },
  sale_customer_missing: {
    th: "ไม่พบลูกค้าที่เลือก",
    ja: "選択した顧客が見つかりません",
    en: "The selected customer was not found",
  },
  sale_customer_inactive: {
    th: "ลูกค้าที่เลือกถูกปิดใช้งานแล้ว",
    ja: "選択した顧客は無効になっています",
    en: "The selected customer is inactive",
  },
  sale_cash_too_low: {
    th: "เงินที่รับมาน้อยกว่ายอดที่ต้องชำระ",
    ja: "受け取った金額が合計より少ないです",
    en: "The cash received is less than the total",
  },
  sale_invalid_delivery: {
    th: "กรุณากรอกข้อมูลจัดส่งให้ครบ: ชื่อผู้รับ รหัสไปรษณีย์ (เช่น 290-0051) และที่อยู่ และเลือกบริษัทขนส่ง (เบอร์โทรไม่บังคับ แต่ถ้ากรอกต้องถูกต้อง)",
    ja: "配送先を入力してください：受取人名、郵便番号（例：290-0051）、住所、配送業者（電話番号は任意ですが、入力する場合は正しい形式で）",
    en: "Fill in the delivery details: recipient name, postal code (e.g. 290-0051), address and carrier (the phone is optional, but must be valid if given)",
  },
  sale_invalid_fees: {
    th: "ค่าบริการจัดส่งไม่ถูกต้อง (ใช้ได้เฉพาะการจัดส่ง ค่าบริการเก็บเงินปลายทางใช้ได้เฉพาะแบบชำระเงินปลายทาง)",
    ja: "配送料金が正しくありません（配送のみ。代引き手数料は代金引換のときだけ）",
    en: "Invalid delivery charges (delivery only; the COD fee only with cash on delivery)",
  },
  sale_cod_requires_delivery: {
    th: "ชำระเงินปลายทางใช้ได้เฉพาะการจัดส่ง",
    ja: "代金引換は配送のときだけ選べます",
    en: "Cash on delivery is only for deliveries",
  },
  sale_fee_tax_rate_missing: {
    th: "ไม่พบอัตราภาษี 10% ที่เปิดใช้งาน ซึ่งจำเป็นสำหรับค่าบริการจัดส่ง ตรวจสอบที่หน้าอัตราภาษี",
    ja: "配送料金に必要な有効な税率10%がありません。税率の画面を確認してください",
    en: "No active 10% tax rate for the delivery charges; check the Tax Rates screen",
  },
  invalid_tracking_number: {
    th: "เลขพัสดุไม่ถูกต้อง ใช้ตัวอักษรอังกฤษ ตัวเลข และขีดกลางได้ไม่เกิน 40 ตัว",
    ja: "お問い合わせ番号が正しくありません。英数字とハイフンのみ、40文字までです",
    en: "Invalid tracking number: letters, digits and hyphens only, up to 40 characters",
  },
  invalid_shipping_status: {
    th: "สถานะการจัดส่งไม่ถูกต้อง",
    ja: "配送状況が正しくありません",
    en: "Invalid delivery status",
  },
  sale_not_delivery: {
    th: "การขายนี้เป็นการรับที่ร้าน ไม่มีข้อมูลการจัดส่ง",
    ja: "この販売は店頭受取のため、配送情報はありません",
    en: "This sale is a store pickup; it has no shipping details",
  },
  sale_already_cancelled: {
    th: "การขายนี้ถูกยกเลิกแล้ว แก้ไขไม่ได้",
    ja: "この販売は取り消し済みのため、変更できません",
    en: "This sale is cancelled and can't be changed",
  },
  sale_not_editable: {
    th: "แก้ไขรายการนี้ไม่ได้ แก้ไขได้เฉพาะออเดอร์เก็บเงินปลายทาง (COD) ที่ยังอยู่ในสถานะกำลังเตรียมของ",
    ja: "この注文は変更できません。変更できるのは、準備中の代金引換（代引き）の注文だけです",
    en: "This order can't be edited: only cash-on-delivery orders that are still being prepared can be",
  },
  sale_already_shipped: {
    th: "พัสดุนี้ส่งออกจากร้านแล้ว ยกเลิกไม่ได้ ถ้าพัสดุถูกตีกลับมาที่ร้านแล้ว ให้เปลี่ยนสถานะจัดส่งกลับเป็น 'เตรียมจัดส่ง' ก่อน แล้วค่อยยกเลิก",
    ja: "この荷物はすでに店から出ているため取り消せません。荷物が店に戻った場合は、配送状況を「発送準備中」に戻してから取り消してください",
    en: "This parcel has already left the shop, so it can't be cancelled. If it came back, set the delivery status back to Preparing first, then cancel.",
  },
  cancel_stock_conflict: {
    th: "คืนสต็อกไม่ได้ เพราะสินค้าบางรายการไม่ได้ขายตามน้ำหนักแล้ว แต่การขายนี้มีทศนิยม กรุณาให้เจ้าของหรือผู้ดูแลตรวจสอบ",
    ja: "在庫を戻せません。計り売りでなくなった商品に小数の数量があります。オーナーまたは管理者に確認してください",
    en: "The stock can't be put back: a product is no longer sold by weight but this sale has a decimal quantity. Ask an Owner or Admin.",
  },
  sale_invalid_request: {
    th: "ข้อมูลการขายไม่ถูกต้อง กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง",
    ja: "販売データが正しくありません。ページを再読み込みしてもう一度お試しください",
    en: "The sale data is not valid; reload the page and try again",
  },
  saved: { th: "บันทึกแล้ว", ja: "保存しました", en: "Saved" },
  deleted: { th: "ลบแล้ว", ja: "削除しました", en: "Deleted" },
  unexpected: {
    th: "เกิดข้อผิดพลาด กรุณาลองใหม่",
    ja: "エラーが発生しました。もう一度お試しください",
    en: "Something went wrong. Please try again.",
  },
} as const satisfies Record<string, Message>;

export type MessageCode = keyof typeof MESSAGES;

export function text(lang: Lang, code: MessageCode): string {
  const message = MESSAGES[code];
  return `${message[lang]} (${message.en})`;
}

// Validation schemas use message codes as their error messages.
export function fieldErrorsFromIssues(
  issues: readonly { path: PropertyKey[]; message: string }[],
  lang: Lang,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const field = String(issue.path[0] ?? "form");
    if (errors[field]) continue;
    const code = issue.message in MESSAGES ? issue.message : "invalid_input";
    errors[field] = text(lang, code as MessageCode);
  }
  return errors;
}
