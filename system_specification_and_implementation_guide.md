# Comprehensive System Specification & Implementation Guide
## Japan Retail Stock, Sales, and Billing System (Omni-Channel & Bilingual)

## 1. Project Overview & Operational Context
- **Target Market Location:** Japan (Strictly compliant with Japanese tax regulations, JPY currency, Japan Standard Time JST, and domestic logistics standards).
- **Deployment & Access Model:** Hosted on a Public Domain (e.g., Vercel or VPS protected by Cloudflare WAF). Public routes are prepared for future e-commerce expansion, while all management, inventory, and point-of-sale features are strictly restricted to authenticated internal staff via **Protected Routes & Middleware**.
- **Supported Languages:** Bilingual interface and master data:
  - **Thai (TH):** For staff/admin management and internal operations.
  - **Japanese (JA):** For system UI, product displays, and legal receipts/invoices.
- **Core Objectives:** Centralized real-time inventory management, customer-group special pricing, dynamic consumption tax calculation (supporting standard, reduced, and custom rates), flexible fulfillment (Store Pickup vs. Home Delivery), and enterprise-grade security against reverse engineering and internal data leaks.

---

## 2. Recommended Technology Stack & Tools
- **Frontend (Web App):** 
  - Framework: **Next.js (React)** with TypeScript and Tailwind CSS.
  - Rendering Strategy: **Server-Side Rendering (SSR)** and Server Actions to ensure all pricing, tax calculations, and business logic remain hidden on the server, preventing client-side inspection (Reverse Engineering protection).
- **Backend & API:** 
  - Runtime: **Node.js** with **TypeScript** (NestJS or Express framework structured in a Modular Monolith architecture).
  - API Security: JWT authentication stored in **HttpOnly Cookies**, Rate Limiting, and HMAC Request Signing.
- **Database & Storage:** 
  - Database: **PostgreSQL** (managed via Supabase or self-hosted Docker container).
  - Security: **Row-Level Security (RLS)** enabled on all sensitive tables to enforce strict data isolation.
- **Infrastructure & DevOps:** 
  - Containerization: **Docker & Docker Compose**.
  - Hosting: Vultr VPS (Tokyo/Osaka region) or Vercel.
  - Edge Security: **Cloudflare** (WAF, DDoS protection, SSL/TLS encryption, Bot management).

---

## 3. Core Modules & Functional Requirements

### A. Inventory & Product Master (Bilingual)
- **Product Entity:** 
  - `id`, `sku`, `barcode` (one barcode per product), `name_ja` (Japanese name for legal receipts), `name_th` (Thai name for staff/admin search), `category_id`, `tax_rate_id` (relational link to dynamic tax rates), `standard_price` (tax-included, always greater than ¥0), `stock_quantity`, `low_stock_threshold`, `is_active`.
  - `cost_price` (**required** when a product is added or edited, whole yen, **tax-included** like all prices; 0 is allowed for gifts; older products may still be empty until saved) is the purchase cost, used only for the profit sales report. It is sensitive: only users with `product.cost.view` can see it and only `product.cost.edit` can change it (Owner and Admin by default, never Staff). Without permission the field is left out of the page and the data sent to the browser entirely. It never appears on receipts, at the register, in search suggestions, or in the general audit entries; a change is logged separately as `product.cost_update`.
  - **Profit report (planned):** each order line records the unit cost at the time of sale (a snapshot, like the applied price), so later cost changes never alter past profit. Profit per line = tax-excluded sale amount minus tax-excluded cost (both are tax-included and share the product's tax rate, so profit = (price − cost) ÷ (1 + rate)). Lines whose product had no cost are reported as "cost unknown" and excluded from profit totals. Viewing the report needs its own permission (to be defined with the report).
- **Pack price (built):** a product may have one **pack**: a fixed bundle sold at its own tax-included price (beans ¥350 a bag, a box of 10 for ¥3,000; meatballs ¥4,000/kg, a 250 g bag for ¥1,200). A pack has a name picked from the managed **Pack Names** list (`pack_names`: Thai and Japanese names, drag-and-drop order, active flag, deactivate instead of delete; starter names Pack, Box, Bag, Dozen, Case, Set), its contents in the product's own unit (whole pieces of 2 or more, or kg with up to 3 decimals for a product sold by weight), a price above zero, an optional barcode (unique across products and packs) and optional special prices per customer group (`product_packs`, `product_pack_group_prices`; one pack per product for now). Selling a pack takes quantity x contents out of the product's stock (one stock movement per product, loose units and packs share the stock; cancelling returns the same). A sale line snapshots the pack (`pack_id`, name, contents, kg flag), the quantity counts packs, and the cost snapshot is the cost per unit times the contents. **Automatic pack pricing:** loose pieces that make up whole packs are charged at the pack price (the remaining pieces at the piece price) when the pack is cheaper than the same pieces; not for free lines or weighed products; group special prices apply to both; the sale is saved as a pack line plus a piece line (`src/server/sales/bundles.ts`, shared by the quote and the checkout). At the register the search popup lists a product followed by its pack and a pack barcode adds the pack; the same product may be on two lines. Setting a pack needs `product.price.edit`.
- **Product Sets (built):** a **set** is several products sold together at prices of their own (Soup set: 1 noodles at ¥250 + 2 eggs at ¥80 each). Managed at `/sets` (menu: Products → Product Sets, needs `product.manage`): Thai and Japanese names (unique), an active/inactive switch (no expiry), and up to 50 products, each with how many of it one set holds (whole number 1-99, default 1) and its tax-included price inside the set (whole yen above 0, starts at the regular price). Products sold by weight can't be in a set. **No customer-group price** applies to a set, and the automatic pack price is not used for its lines. At the register staff type the set's name in the same search box (sets are listed above products, with the contents and price) and add it like a product; the cart shows one entry with its products, and a quantity of sets (whole). The server prices every product at the set's price (tax by each product's own rate), takes each product's stock (one stock movement per product, shared with loose units and packs of the same product), and the sale keeps **one line per product** carrying the set's name and how many sets were bought (`price_source = 'set'`; a snapshot, so changing the set later never alters an old receipt). The receipt and delivery note show a "セット: name × n" title above the set's lines; cancelling puts every product back; the profit report uses each product's cost as usual. A set that is off, deleted, holds a product that is off or now sold by weight, or lacks stock cannot be sold (the register says why and Pay stays off). A cash-on-delivery order's sets can be changed like any other line (priced again at the set's current prices). Migration `0023`.
- **Categories:** A flat list of categories with Thai and Japanese names (no nesting).
- **Customer-Group Pricing:** 
  - The store creates its own customer groups (see section F). Instead of fixed price levels, each product has a required standard price (used by guests and as the fallback) plus an optional special price for each customer group, entered when the product is created or edited.
- **Real-Time Stock Deduction:** 
  - Stock must deduct instantly upon transaction completion, preventing double-selling between in-store sales and online manual orders.
  - Every stock change (stock in, adjustment, sale, return) is written to an append-only `stock_movements` history with the quantity change, the quantity after, the reason, and who did it. Stock can never go below zero.
- **Receive Stock page (built):** `/stock/receive` (`inventory.adjust`): choose up to 500 products by search or barcode scan, see their current stock, type the quantity received for each (decimals only for weighed products) and save; each quantity is added to the stock in one all-or-nothing transaction, with a normal `stock_movements` "stock in" entry per product (optional shared note) and one `inventory.receive` audit entry. It never sets or lowers stock.
- **Product & Stock Import from File (built):** Users with the `inventory.adjust` permission can import products and stock from an Excel (.xlsx) or CSV file (UTF-8 or Shift-JIS) at Products → Import products, for example a supplier delivery list, a stocktake or a list of new products. Behaviour (confirmed with the owner):
  - Rows are matched to products by SKU, or by barcode when the row has no SKU. Each row has a Type column: `in` is a stock in (adds quantity), `count` is a counted quantity (adjustment, a note/reason is required). One row per product, up to 3,000 rows and 2 MB.
  - A preview step shows matched rows, unknown SKUs, and invalid quantities, and nothing is saved until the user confirms (the file is read and checked again on confirm).
  - The import is all-or-nothing, each row becomes a normal `stock_movements` entry (so the history and audit log stay complete), and the file is checked on the server (size and type limits, no formulas executed).
  - A downloadable template file (Thai/Japanese headers) defines the format: SKU, Barcode, Name TH, Name JA, Category, Price (tax-included), Cost (tax-included), Tax rate, Sold by weight, Low stock alert, Pack name, Pack contents, Pack price, Pack barcode (the pack of a new product, all empty = none), Type, Quantity, Note.
  - **Creating products:** a SKU the shop doesn't have, with both names and a price, creates a product (category by Thai/Japanese name, an active tax rate or the default, sold by weight yes/no, low-stock alert; the Quantity is its opening stock). It needs `product.manage` and `product.price.edit` too, like the Add product form, and each new product is audited as `product.create`. A SKU the shop already has only has its stock changed, and the file can never overwrite an existing product: its names and price in the file must be empty or identical, otherwise the row is refused (this stops a SKU clash from changing the stock of the wrong product). The template's Products sheet is empty and its examples are on a separate sheet, so nothing is imported by accident.

### B. Dynamic Tax Engine & Qualified Invoice System (インボイス制度)
- **Dynamic Tax Rates Master Table (`tax_rates`):**
  - Instead of hardcoding only 8% and 10%, the system uses a relational `tax_rates` table (`id`, `name`, `rate_percentage`, `is_active`) to support standard rates, reduced rates, and custom rates (e.g., 2%, 5%, or any future adjustments).
- **Product Tax Mapping:**
  - Each product links to a `tax_rate_id`, allowing flexible assignment of different tax rates per product.
- **Qualified Invoice Requirements:**
  - Generated receipts/invoices must display the store's **Registered Invoice Issuer Number (適格請求書発行事業者の登録番号 - T-Number)**, sub-totals separated by each active tax rate, and total consumption tax collected according to National Tax Agency (NTA) standards.
- **Sold by weight:** A product can be flagged "sold by weight" (for example fresh vegetables). Its price is **per kg**, tax-included (e.g. ¥200 per kg), and its stock is counted in kg. At the register the cashier (any user with `sale.create`, no extra permission) weighs the item and types the weight in kg, e.g. a bag of 0.435 kg is 0.435 × ¥200 = ¥87; several bags of the same product can be added as `0.435+0.52`. The weight is shown on the receipt and listed in the sale's audit entry (confirmed with the owner, whose staff weigh fresh vegetables at the till). Only these products accept decimal quantities, up to 3 decimals (e.g. 0.786), in sales, stock in, stock counts and file imports; every other product holds whole numbers. A line total is the unit price times the quantity, rounded to the nearest yen (0.786 × ¥1,200 = ¥943). Stock can't be switched back to whole-number selling while it has decimals.
- **Currency & Rounding:**
  - Japanese Yen (JPY) - Integer-based calculations with standard NTA rounding rules.
- **Tax-Included Pricing:**
  - All prices entered in the system (standard price and customer-group special prices) are **tax-included (税込)**. The price a customer sees is the price they pay.
  - Tax is calculated by extracting it from the tax-included total, per tax rate: for each rate on a receipt, sum the tax-included amounts, then tax = amount × rate ÷ (100 + rate), with the rounding applied once per rate per receipt, as required for Qualified Invoices. The owner chose rounding to the **nearest** whole yen, halves up (10.434 → 10, 10.732 → 11; e.g. ¥10,921 at 8% contains ¥808.96 of tax, which is ¥809). The tax-excluded subtotal is the tax-included amount minus that tax.
  - Prices and tax amounts are stored as integer yen; the calculation runs on the server only.

### C. In-Store Sales & Guest Checkout (POS-like Web Interface)
- **Reference document:** The store's existing delivery note (納品書, e.g. 納品No. 000015559) is the model for the printed layout: store name, postal address, phone and T-number at the top; a numbered line table with ※ on reduced-rate (8%) items, quantity, tax-included unit price and amount; per tax rate the amount before tax (対象), the tax (消費税) and the total (合計); the note "※印は軽減税率(8%)適用商品"; product names in Japanese followed by Thai. The in-store receipt is a narrow version of it; the A4 delivery note belongs with online orders (section D), which also have non-product lines such as COD fee (代引き手数料), cool fee (クール料金) and shipping (送料), charged at 10%.
- **Stock check at the register:** a product can't be sold beyond its stock. The register limits the quantity, and the server checks again at payment with the product rows locked, so two cashiers can't both sell the last item; a refused sale saves nothing.
- **Authentication & RBAC:** Staff login with restricted roles (No access to price editing, user management, or system settings).
- **Discounts (built):** a discount is given **per tax rate**: the register has one box for each rate in the cart (e.g. 8% and 10%), each yen or percent (whole numbers), coming off the products of that rate only; delivery charges are never discounted. **Every discount needs a reason** (a required note, enforced on the server and shown on the order page on screen only, audited, never printed). The receipt and delivery note show one discount line per rate; the tax of each rate is worked out after its discount. Stored in `sale_discounts` (append-only) and `sales.discount_note`; older sales with one whole-receipt discount still print as before. Migration `0024`.
- **Free (¥0) Items (built):** Gifts and products given to a manufacturer are given away with an explicit **Free** button on each cart line (shown only with the `sale.free` permission: Owner, Admin and Staff by default; the server checks it too), never by leaving a price empty or zero. Lines can be free one by one, in a paid order or in a whole order (total ¥0, no tax lines, no cash to type). The sale needs one reason (gift, for manufacturer, or other) and **always a note**, whatever the reason. It is still a normal order with a receipt number that deducts stock; free lines are recorded with price source `free`, price 0, and their cost snapshot (so the Profit report shows the cost as a loss). The receipt marks free lines (無償) and prints the reason; the note is shown on the order page on screen only, never printed; it is audited as `sale.create` and a separate `sale.free` entry.
- **Customer Options (CRM vs. Guest):**
  - **Member Lookup:** Search by phone number to pull existing customer profiles and their customer group's special prices.
  - **Guest Checkout / Walk-in (一般顧客):** A quick-action button for customers who do not wish to provide phone numbers or personal data. Transactions under this mode proceed instantly without mandatory customer fields.
- **Anonymous Receipt Generation (Simplified Invoice):**
  - For walk-in sales without customer profiles, the system generates a standard **Simplified Qualified Invoice (適格簡易請求書 / レシート)** compliant with Japanese NTA rules (omitting buyer name for retail sales under ¥10,000, displaying T-Number, tax breakdowns, and JPY currency).
- **Fulfillment Selection:** Choose between **Store Pickup (店舗受取)** or **Home Delivery (自宅配送)**. Built in the register: a delivery requires the recipient's name, 7-digit postal code and address and a carrier (the phone is optional; if typed it must be 8-15 digits) (Yamato / Sagawa / Japan Post / other); the customer's saved address pre-fills it; delivery charges (送料, クール料金, 代引き手数料) are typed in at the register at 10% tax; a delivery may be paid by bank transfer, cash, or cash on delivery (代引き, collected by the carrier). Stock is deducted when the order is created. Tracking numbers and shipping status are updated later from the sales list (built: `/sales`, `/sales/<id>/shipping`).
- **Cancelling a sale (built, confirmed with the owner: cashiers can cancel too):** permission `sale.cancel` (Owner, Admin and Staff). A reason is required. The sale is kept (never deleted) marked cancelled with who, when and why; all its lines go back into stock as `return` stock movements in one transaction; it is audited (`sale.cancel`, with the reason and the quantities returned). A delivery that has shipped or arrived must be set back to "preparing" first. A sale can be cancelled only once.
- **Payment Processing:** The store owner confirmed the store accepts only **cash** (with automated change calculation) and **bank transfer** (recorded only, no payment integration); for deliveries, **cash on delivery (代引き)** is also used, as on the store's own delivery note (the carrier collects the money, nothing is taken at the counter). Credit card, QR / PayPay and IC cards are out of scope; add them later only if the owner starts accepting them.
- **Search with Live Suggestions (applies to every search box):** As the user types, show a suggestion popup that updates with each keystroke so staff can pick a result quickly instead of typing the full value. Matches Thai name, Japanese name, SKU, and barcode; supports keyboard and touch selection; returns only the fields the popup needs and never restricted data (see `AGENTS.md`, "Search inputs: live suggestions").

### Store details (printed on receipts and delivery notes)
Confirmed by the store owner (from its delivery note and company profile). These are the starting values of the store-details setting (Owner only, `settings.manage`); receipts read them from the database, never from the code.
- Company: 株式会社 プラトーン・アジアンフード / Plathong Asian Food Co.,Ltd.
- Address: 〒290-0051 千葉県市原市君塚2-13-11 パールグレイ1階 / 290-0051 Chiba-ken, Ichihara-shi, Kimizuka 2-13-11, Parugurei 1F
- Phone: 0436-23-1542
- Email: plathongstore@gmail.com (kept off the narrow receipt)
- Registered Invoice Issuer Number (T-number): **T9040001055774** (confirmed by the owner)
- Built: the **Store Details** screen (`/settings`, Owner only) edits these; the migration writes the values above. Receipts (80 mm) and the A4 delivery note (納品書) print them, in Japanese, at `/sales/<id>`; anyone who can sell (`sale.create`) or has `sale.view` opens any sale. An empty T-number leaves its line off.

- **Owner accounts are hidden from Admins:** on the Users screen an Admin never sees an Owner (no row, name or email, and the Owner's edit page is not found). Owners see everyone; Admins manage Staff only.

### Reports (built)
- **Editing a COD order (built):** with `sale.edit` (Owner and Admin by default) the items of a completed cash-on-delivery order that is still "Preparing" can be changed (the register-like editor at `/sales/<id>/edit`); pickup and bank-transfer orders, shipped, delivered and cancelled orders can't. Everything is re-priced at today's prices (customer group prices included), the delivery and customer stay, the old version is kept append-only in `sale_revisions` (who, when, what), the stock moves by the difference only, the receipt number stays and the documents show "訂正済み". Audited as `sale.edit`. The database protection on sales is lifted only for that sale and only in that transaction.
- **Sales report** (`report.sales`; Owner and Admin by default, grantable to Staff by the Owner): period in whole Japan-time days; totals, by day, by payment method, pickup vs delivery, by tax rate (for accounting), top products; CSV download. Cancelled sales are excluded and only counted. No cost or profit data.
- **Sales by Product report (built)** (`/reports/products`, `report.sales`): the quantity of every product sold in a period (Japan-time days), in the product's own unit (a pack counts its contents), with the part given away free, packs sold, units sold in sets, receipts and sales amount (line totals, before the whole-sale discount); sorted by quantity, sales or SKU; one product can be searched to show only it with a per-day table; CSV with every product; cancelled sales left out; no cost or profit.
- **Profit report** (`report.profit`, **Owner only**, confirmed with the owner: nobody else may see profit; not grantable on the Roles screen and the page also requires the Owner role). Profit before tax with margin plus the tax-included figures, by day and by product, from the cost price recorded on each sale line at the time of sale (`sale_items.unit_cost`); lines without a cost price are not counted and are reported; delivery charges are not part of the profit.

### Roles & Permissions screen (built)
- Owner only (`role.manage`): a table of checkboxes (permissions grouped by area × Owner / Admin / Staff). The Owner always has every permission; `role.manage` can't be given to another role. Changes apply at once and are audited with what was given and taken away.
- New features/pages add their own permission automatically: permissions are defined in code, synced to the database when the server starts (default grants to Admin/Staff once, never overriding the Owner's later choices), always given to the Owner, and listed on the screen without any manual step.

### D. Online Social Order Entry (Admin-Assisted for Facebook / Line / IG)
- **Lead & Customer Profiling:** Capture social channel tags (Facebook, Line, IG), customer name, Japanese postal code (7 digits `〒 XXX-XXXX` with auto-filling Prefecture/City/Town), and detailed shipping address.
- **Order Creation & Pricing:** Admins build carts, apply special social promotional pricing, and calculate shipping fees.
- **Fulfillment & Shipping:**
  - Support Japanese domestic carriers: **Yamato Transport (クロネコヤマト)**, **Sagawa Express (佐川急便)**, and **Japan Post (日本郵便)**.
  - Input and track **Tracking Numbers** and generate shipping labels.
- **Payment & Slip Verification:** Upload customer bank transfer slips (銀行振込) or Cash on Delivery (代金引換 / Daibiki with fee calculation), verify, and approve to trigger real-time stock deduction.

### E. Bilingual Localization & Translation Caching System
- **Translation Library & Free API Integration:**
  - Use a lightweight translation library or wrapper connected to a free-tier translation API (e.g., Google Translate Free API / LibreTranslate) to dynamically translate UI labels or unstructured product notes between Thai and Japanese.
- **Database Translation Cache (`translations` table):**
  - Schema: `id`, `source_text`, `source_language`, `target_language`, `translated_text`, `created_at`.
  - **Caching Mechanism:**
    1. Before sending any request to the external free-tier translation API, the backend middleware must query the local `translations` cache table.
    2. If the exact `source_text` and `target_language` exist in the database, return the stored `translated_text` instantly.
    3. If not found, call the free-tier translation API **once**, store the result immediately into the `translations` table, and then return it.
    * **Purpose:** This prevents redundant API calls and completely eliminates the risk of hitting API rate limits on free-tier versions.

### F. Customer Groups & Special Prices
- **Customer Groups:** The store creates and manages its own customer groups (for example Member, VIP, Wholesale). There are no fixed built-in groups. The only privilege a group has is a **special price per product**; groups have no tax privilege (tax always follows the product's tax rate).
- **Membership:** Each customer is assigned to one group when the customer is created, and can be changed later. Guests (no customer profile) have no group and always pay the product's standard price.
- **Special Prices:** On each product, the store enters the standard price and, optionally, a special price for any group. At checkout the server looks up the price for the customer's group on each product; the client never decides it.
- **Missing Price Rule:** If a product has no special price for the customer's group, the product's standard price is used. Every product must have a standard price, and a missing or zero price is never treated as free (free items use the explicit "free" mode, see audit and permission rules).
- **Management:** Permissions are split so each action is controlled separately: `customer_group.manage` creates, renames, and deletes groups; `customer.create` adds new customers (Owner and Admin only); `customer.manage` edits customers and assigns or changes their group; `product.price.edit` sets the standard price and each group's special price. Owner and Admin have all three by default; Staff have `customer.manage` only, so they can edit existing customers but not add new ones (an Owner or Admin adds them; the address fields stay optional). At the register a Staff member can still type a delivery address for that one sale. A group that still has customers cannot be deleted. Changes to special prices or a customer's group are recorded in the audit log, because they affect prices.
- **Receipts and Orders:** Each order line records the group and the price actually applied at the time, so later changes to a group or a price do not alter past orders and receipts. This applies to both in-store sales and admin-assisted social orders.

---

## 4. Security Architecture & Anti-Reverse Engineering Measures
1. **Zero Client-Side Business Logic:** All pricing rules, tax computations, and inventory validations are processed on the Node.js backend. Frontend only renders UI views.
2. **Code Obfuscation:** If any client-side build is deployed, apply advanced obfuscation (e.g., Jscrambler) to protect source code from reverse engineering.
3. **Session Security & RBAC:** Enforce strict Role-Based Access Control (Owner, Admin, Staff) with short-lived JWT tokens in HttpOnly Cookies and automatic idle timeout.
4. **Audit Logging:** Record immutable logs for sensitive actions (price overrides, inventory adjustments, order deletions, failed logins; successful logins and logouts are deliberately not recorded) to prevent internal fraud. The Audit Log screen (`audit.view`: Owner only by default, so Admins can't see it; the Owner may grant it on the Roles screen) shows them read-only, newest first, with filters and the values before and after each change; secrets are never shown and the cost price only to users who may see costs.
5. **Database Hardening:** PostgreSQL RLS policies combined with Cloudflare WAF protection against automated scrapers and SQL injection.