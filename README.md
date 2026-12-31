# Plathong Asian Food

Internal retail operations for the Japanese market, with Thai and Japanese
interfaces. The application is built as a Next.js App Router modular monolith.

## Development

Install dependencies and run the development server:

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Run the available checks:

```bash
npm run lint
npm run build
```

## Testing

```bash
npm test          # unit + database tests (about 10 seconds)
npm run test:e2e  # builds the app and drives it in a real browser (about 4 minutes)
npm run test:all  # lint + everything above
npm run test:watch
```

- `tests/unit`: validation, image processing, messages, password emails.
- `tests/integration`: services, permissions, migrations and seed data against a
  real PostgreSQL that is started from the `embedded-postgres` package in a
  temporary folder (nothing to install, nothing persisted).
- `tests/e2e`: Playwright specs for login and passwords, products, stock and refill
  alerts, infinite-scroll lists, drag-and-drop category order, customers, tax rates, categories, customer groups, users, security and
  the layout on phone-sized screens. They run against a production build with fake
  Supabase Auth/Storage and a fake mail server (`tests/support/services.ts`).

The tests never read `.env.local` and only use `127.0.0.1`, so they cannot touch
the real database, accounts or email. The first run needs
`npx playwright install chromium webkit`. Failed e2e runs keep screenshots and
traces in `test-results/` (`npx playwright show-trace <trace.zip>`). GitHub Actions
runs everything on each push and pull request (`.github/workflows/test.yml`).
See [AGENTS.md](./AGENTS.md#tests-are-part-of-every-change-required) for the rules
about adding tests with every change.

## Database

PostgreSQL (Supabase) with [Drizzle ORM](https://orm.drizzle.team). Copy
`.env.example` to `.env.local` and set `DATABASE_URL`, then:

```bash
npm run db:migrate   # apply migrations in ./drizzle
npm run db:seed      # idempotent: permissions, roles, default tax rates
npm run db:generate  # create a migration after changing src/db/schema
```

Re-running `db:seed` is safe: permissions removed from the code are deleted,
new permissions are granted to the default roles, and anything an Owner changed
afterwards is kept. You normally don't need it for permissions any more: the server
syncs them itself when it starts (see **Roles and permissions** below). It is still the
way to add the default tax rates on a brand-new database.

Schema lives in `src/db/schema`. Users sign in with Supabase Auth;
`user_profiles` links each auth user to one role. Roles map to permissions
through `role_permissions`. `audit_logs` is append-only (enforced by a trigger);
rows older than 1 year are removed daily by `public.purge_audit_logs()`, scheduled
with `pg_cron` at 03:00 JST. If `pg_cron` is not enabled when migrating, enable it
in Supabase (Integrations → Cron) and re-run the schedule from
`drizzle/0002_audit_logs_retention.sql`.

Catalog tables: `tax_rates`, `categories`, `products`, `customer_groups`,
`customers`, `product_group_prices` (special price per product per group) and
`stock_movements` (append-only stock history). All prices are tax-included
whole yen and a price is never zero (free items use an explicit free sale mode).
Products also have a **required** tax-included `cost_price` (0 is fine for gifts) for the profit
report; it is only visible with `product.cost.view` and only editable with `product.cost.edit`
(Owner and Admin by default). Adding a product therefore needs `product.cost.edit` too. Products
that existed before the field became required may still have none; give them one the next time
they are saved.

A new product starts with the store's default tax rate: the "Default" radio on the
Tax Rates screen (the reduced 8% food/drink rate is the default out of the box).
Only an active rate can be the default and the default can't be deactivated until
another is chosen; if no default is set, the first active rate is used. Each
product's rate can still be changed.

The catalog tables have RLS enabled with no policies, so they
are reachable only through the server's database connection.

## Authentication

Staff sign in at `/login` with Supabase Auth (email + password). Sessions live in
HttpOnly cookies; Supabase is only called from the server. Everything except `/`
and `/login` requires a session (see `src/proxy.ts`), so new pages are private by
default.

Real authorization happens in `src/server/auth`: `requireUser()` and
`requirePermission(code)` verify the session with Supabase and load the active
profile and permissions from the database. Call them at the start of every
Server Action, Route Handler, and data query; hiding a button is not an access
check. Failed and denied logins are written to `audit_logs`; successful logins and logouts are
not (by the owner's choice).

### Forgot password

"Forgot password?" on the login page opens `/forgot-password`, which asks for the
account email. The answer is always the same message, so it can't be used to find
out who has an account. For an active staff account the app emails a one-time link
(through the app's own SMTP settings, see Users below), at most 5 an hour and 1 a
minute per account. The link opens `/reset-password/confirm`, where the user
presses **Continue** (so mail scanners that open links can't use up the one-time
link). After that, `/reset-password` accepts a new password (min 12 characters,
different from the old one); it can only be reached through a confirmed link, and
saving signs the user out on every device. The request and the completed reset are
written to the audit log (the password never is).

Supabase only creates the one-time token (admin API); the email itself is sent by
the app, so no Supabase email template, Supabase SMTP, Site URL, or Redirect URL
setup is needed. Links last as long as Supabase's **Email OTP Expiration**
(Authentication → Sign In / Providers → Email; default 1 hour, up to 24 hours).
Raise it so a new user's welcome link doesn't expire before they open it.

### First-time setup

1. In Supabase → **Authentication → Sign In / Providers**, turn **off** "Allow new
   users to sign up". Staff accounts are created by an Owner only.
2. In Supabase → **Authentication → Sessions**, set an **inactivity timeout**
   (Pro plan) so idle staff are signed out automatically.
3. Add `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` to
   `.env.local` and to Vercel (see `.env.example`; mark the secret key Sensitive).
4. Create the first Owner (prompts for email, name, and a hidden password):

```bash
npm run db:create-owner
```

5. Create the storage bucket for product photos (public bucket
   `product-images`, 2 MB limit, JPG/PNG/WebP only; safe to re-run):

```bash
npm run db:setup-storage
```

## Products

`/products` lists products with live search suggestions (name in Thai or
Japanese, SKU, or barcode; ignores case, spaces, and full-width characters). Each
product has a tax-included standard price and an optional special price for each
customer group; an empty group price means the standard price. Creating a product
records its opening quantity as a "stock in" movement. Products are deactivated,
never deleted. Photos are shrunk to 800 px in the browser before upload, checked on
the server by file signature (JPG/PNG/WebP, max 2 MB), and stored in the public
`product-images` bucket.

**Pack price (a second price).** A product can also be sold as one fixed pack with its own
tax-included price, for example beans ¥350 a bag and a box of 10 for ¥3,000, or meatballs
¥4,000/kg and a 250 g bag for ¥1,200. On the product form, the "Pack price" box has the pack
name (picked from the **Pack Names** screen, `/pack-names`: Pack, Box, Bag, Dozen, Case and Set
to start with; drag to reorder, deactivate instead of deleting, needs `product.manage`), the
contents (whole pieces, 2 or more; kg with up to 3 decimals for a product sold by weight), the
price, an optional barcode, and an optional special price per customer group. The pack
needs `product.price.edit`; emptying its fields removes it. At the register the search popup lists
the product and, right after it, its pack; scanning the pack's barcode adds the pack. The same
product can be on two cart lines (loose units and packs) and they share one stock: a pack takes
its contents out of the stock (stock check, sale and cancel all work in the product's own unit).
**The pack price applies by itself:** when the pieces on a cart line make up whole packs, each
pack's worth is charged at the pack price and only the pieces left over at the piece price (¥200 a
piece, 5 for ¥800: 6 pieces = ¥800 + ¥200; 4 pieces stay ¥800). The cashier keeps one cart line, which shows
"ใช้ราคาแพ็คอัตโนมัติ: 1 × แพ็ค (5) ¥800 + 1 × ¥200", and the sale is saved as a pack line plus a piece line.
It is never used when the pack is not cheaper than the pieces (the customer is never charged more), for
free lines or for weighed products, and a customer group's special piece and pack prices are used.
Each sale line keeps the pack's name, contents and price as they were, the receipt shows
"箱 (10)", and the cost of a pack is the product's cost times its contents. Migration `0019`
adds the tables and the starter names.

**Product sets.** A set is several products sold together at special prices (for example a Soup set:
1 noodles at ¥250 and 2 eggs at ¥80 each). On **Products → Product Sets** (`/sets`, needs
`product.manage`) you give the set a Thai and a Japanese name, pick the products (search, quantity
starts at 1, the price starts at the regular price) and set each product's price inside the set
(tax-included whole yen). A set has no expiry and no customer-group price: switch it on or off instead
of deleting it. At the register, staff type the set's name in the search box and add it; the server
prices each product at the set's price, takes each product's stock and the sale keeps one line per
product with the set's name (the receipt and delivery note hide those products and show ONE line per set: "セット: name × n" with the Thai name, the price of one set and the total; the products stay in the sale data, stock and reports).
A set can't be sold when it is off, a product in it is off or now sold by weight, or the stock is
short. Cancelling puts the stock back, and the items of a cash-on-delivery order can be edited with
sets too. Migration `0023` adds the tables.

`/products/[id]/stock` shows a product's stock and its history (anyone who can
view products). With the `inventory.adjust` permission you can record a **stock
in** (adds to the stock) or an **adjustment** (sets the stock to the counted
quantity, a reason is required). Stock never goes below zero, the product row is
locked while it changes, every change is added to the append-only
`stock_movements` history, and is written to the audit log. The product list can
be filtered to low-stock and out-of-stock products.

**Receiving stock for many products** (`/stock/receive`, Products section of the menu, needs
`inventory.adjust`). Search or scan products (up to **500** at a time), see each one's current stock,
type the quantity received (whole numbers; up to 3 decimals for products sold by weight) and see the stock it
will have. **Save** adds every quantity to its product's stock in one transaction: nothing is saved if any
line is wrong. Each product gets a normal "stock in" entry in its history (with the optional note) and one
`inventory.receive` audit entry covers the whole receipt. **Cancel** leaves without saving. This page only
adds stock; to set a counted quantity use the product's stock page or the import. Logic in
`src/server/stock/receive.ts`.

**Low-stock alerts.** A sold (active) product needs refilling when its stock is at
or below its "Low-stock alert at" level, or is empty. The dashboard shows a
"Needs refilling" card (empty products first, then the ones furthest below their
level), and the Products menu entry gets a red count badge on every page. Both
are only shown to users with `inventory.adjust`, and the product list can be
filtered with "Needs refill". A product whose alert level is 0 is only flagged when
it reaches 0 stock, so set the level on every product you want warnings for.

## Product and stock import

Products → **Import products** (needs `inventory.adjust`) creates products and changes
stock from an Excel (.xlsx) or CSV file (UTF-8 or Shift-JIS). Download the template there (its สินค้า sheet is empty; the ตัวอย่าง sheet shows sample rows to copy, so nothing is imported by accident; the วิธีใช้ sheet explains every column in Thai and Japanese);
the file follows its columns: SKU, Barcode, Name TH, Name JA, Category, Price (tax-included),
Cost (tax-included),
Tax rate, Sold by weight, Low stock alert, Pack name, Pack contents, Pack price, Pack barcode, Type, Quantity, Note. Headers may be Thai,
Japanese or English (the English name in brackets is what is read).

- A SKU the shop **already has** changes that product's stock: Type `in` adds, `count` sets
  the counted number and needs a Note. This file never edits an existing product, so for such
  a SKU the names and price must be **empty** (or exactly the same); if they differ the row is
  refused ("this SKU already belongs to a different product"), so a SKU clash can never change
  the stock of a product you did not mean. The old five-column files still work.
- A SKU the shop **doesn't have**, with both names, a price and a **cost**, **creates a product**: category
  (Thai or Japanese name, optional), tax rate (an active rate; empty = the default rate),
  sold by weight (yes / no), low-stock alert, and the Quantity becomes its opening stock.
  The same rules as the Add product form apply, and creating needs `product.manage` and
  `product.price.edit` and `product.cost.edit` as well (without them those rows are refused; stock rows still work).
  A new product needs a SKU; a barcode alone only finds an existing product.
- The four **Pack** columns (name, contents, price, barcode) give a new product its pack (second
  price): all four empty = no pack; the name must match an active name on the Pack Names screen
  (Thai or Japanese), the contents follow the form's rule (2 or more pieces, or kg for a weighed
  product), and the barcode can't be any product's or pack's. An existing SKU ignores them.

**Check file** shows a preview (new products are marked, with their price) and saves nothing;
**Confirm import** saves it all in one transaction, or nothing at all if any row is wrong. Each
stock row becomes a normal stock movement, each new product gets a `product.create` audit entry
like one added by hand, and one `inventory.import` entry summarises the file. Logic lives in
`src/server/stock-import` (`parse.ts` file reading, `plan.ts` row rules, `service.ts`
database).

## Note for the customer

The register has an optional **Note for the customer** box (up to 300 characters, line breaks allowed) above the
summary. It is saved in `sales.print_note` (migration `0026`) and printed on the **A4 delivery note**, in the free space
left of the totals (not on the narrow receipt). Unlike the discount and free-sale notes, which stay on screen, this one is
meant for the customer. It can be changed or cleared when a COD order is edited (the old one is kept in the revision) and
is audited as `printNote`.

## Camera scanner (phones and tablets)

The product form's **Barcode** and **Pack barcode** fields also have a camera button (`scanLang` on `TextField`): one scan fills the field and the window closes. The register (`/pos`) and Receive Stock (`/stock/receive`) search boxes have a **Scan with camera** button that opens
a full-screen scanner (`src/components/camera-scanner.tsx`, switched on with the `scanLang` prop of `SearchCombobox`).
It reads JAN/EAN-13, EAN-8, UPC-A/E, Code 128 and QR codes, shows an aiming frame and a flash switch where the camera
has one, beeps, vibrates and flashes green on a read, and has a box to type the code when the camera can't be used. The window closes about 0.7 s after a successful scan so the cart or list behind it is visible; the **Keep scanning** checkbox keeps it open for many items.
A code is looked up exactly like a scanner gun's code (the box's `onEnter`), so the screens need no scanner code of
their own. The same code seen again within 1.2 s (and for as long as it stays in view) is ignored, so a double read
never adds a second one. The camera needs HTTPS (or localhost) and the user's permission; denied, no camera, camera
in use, unsupported browser and plain http each show a Thai/Japanese message. Frames are read with the browser's
`BarcodeDetector` when it supports all six formats, otherwise with `@zxing/library` (Safari on iPhone/iPad), loaded
only when the scanner opens (`src/lib/barcode-decode.ts`). No image leaves the device.

## Prices and tax from a file

Products → **Prices & tax** (`/products/prices`, `product.price.edit`) is for changing many prices at once, for
example when a tax rate changes. **Export** downloads the active products as Excel or CSV: SKU and the two names
(read only), tax rate, price, cost, pack price and, per customer group, a `Group price: NAME` and a `Pack group price: NAME` column. Stock and every
other field are not in the file. Edit it in Excel and upload it: **Check file** shows each change as old → new and saves
nothing; **Confirm update** saves in one transaction (all or nothing). An empty cell means "no change", a column that
is not in the file is not touched, prices are whole yen above zero (cost may be 0), the tax rate must be an active one,
and a pack price needs a pack. The tax rate column needs `product.manage` and the cost column `product.cost.edit` +
`product.cost.view`; people without them get a file without those columns, and a file that has them is refused.
Each changed product gets a `product.price_update` audit entry (cost on its own `product.cost_update`) and one
`product.price_import` entry summarises the file. Logic lives in `src/server/price-update` (`parse.ts`, `plan.ts`,
`service.ts`, `export.ts`); it reads files with the same `readGrid` as the stock import.

## Sales (POS) — in progress

Built so far: the register screen at `/pos` (scan or search products, cart, optional
customer for group prices, a yen or percent discount per tax rate, cash with change or bank transfer;
the cart asks the server for prices and totals after every change, `quote.ts`), the money rules (`src/server/sales/calc.ts`: tax once per
rate rounded to the nearest yen, discounts per tax rate, decimal weights), the sales tables
(migrations 0011-0013 and 0016; sales are never deleted or edited, only cancelled) and the
checkout (`checkout.ts`, called through the `checkoutSale` action). The checkout looks
every price up itself (group price for a customer, else standard), locks the products,
refuses anything beyond the stock and saves the sale, its lines, tax lines, the stock
history and the audit entry in one transaction: any problem saves nothing. Each attempt
carries a request id, so paying twice by accident makes one sale. Receipt numbers are
`2026-000123`, restarting each year in Japan time. Each sale is **store pickup** or **home delivery** (migration 0014): a delivery asks for the
recipient's name, postal code (`290-0051`) and address (the phone is optional: some cash-on-delivery customers have none; if given it must be valid and is kept as empty/null otherwise), and a carrier (Yamato,
Sagawa, Japan Post, other); the address can be saved on the customer and fills the form.
**Parcels.** Choosing Home delivery shows one box, **the number of parcels** (1-20, required). Typing it makes
one row per parcel with three boxes: the **delivery fee**, the **type** (Cool 冷蔵 / Freeze 冷凍 / Normal 常温,
Normal by default) and, only for Cool and Freeze, an **additional fee** (both tax-included whole yen, at least ¥1).
These replace the old Shipping and Cool delivery boxes, and the optional **COD fee** box (代引き手数料, tax-included yen, taxed at 10%) is
shown when a home delivery is paid by cash on delivery; empty means no fee, and it is kept when a COD order is edited. Lowering the
number keeps what was typed in the removed rows if it is raised again. The parcels' fees are taxed at 10% with the
rest of the sale, can be discounted by the 10% discount, and are stored in `sale_parcels` (append-only, one row per parcel, migration
`0025`). On the **A4 delivery note** (and the narrow receipt) a "配送情報 発送個数 N個" block lists the parcels grouped by
type (① 冷凍, ② 冷蔵, ③ 常温): for cool and freeze an "クール料金 n" row (the additional fee) and a "送料" row, for
normal a "送料 n" row, each with a count, a unit price and an amount; parcels of the same type with the same fees
are merged into one row with a count (2 x 600 = 1,200). The Sales and Profit reports count the fees as delivery
charges. Older orders keep their shipping / cool charges as before; editing such a COD order turns them into one
parcel for the editor to check. The server still accepts shipping and cool in `fees` (the register no longer sends them).
The parcels' fees are typed in at the register
as tax-included amounts at 10% and are part of the per-rate tax. A delivery can be paid by
bank transfer, cash, or cash on delivery (代引き, the carrier collects; nothing is taken at the
counter). Stock is deducted when the order is made. The tracking number and status can be
filled in later (the database allows exactly those changes on a delivery).

When the Pay button is off, a yellow box right above it lists why (empty cart, a weight not typed, the
recipient's missing name / postal code / address for a delivery or cash on delivery, a bad discount
or charge, not enough cash), so the register never just looks broken.

**Products sold by weight** (fresh vegetables, meat). On the product form (Products → Add / Edit) the
**How it is sold** switch under the price turns it on: its labels change to "Price per kg" and the product
list shows `¥200/kg` and the stock in kg. The
product's price is **per kg**, tax-included (for example ¥200 per kg), and stock is counted in kg. At the
register the cashier weighs the item and types the weight in kg: the line starts empty with the cursor
in its weight box, the price is price per kg x weight rounded to the yen (0.435 kg x ¥200 = ¥87) and
nothing can be paid until the weight is typed. Enter goes back to the search box for the next product;
scanning the same product again goes back to its weight box (it never adds 1 kg), and several bags can
be added in the box as `0.435+0.52`. Any cashier (`sale.create`) can do this; only the product's
"sold by weight" switch and price are Owner/Admin. The weights are on the receipt (`0.435 kg x ¥200/kg`)
and in the sale's audit entry.

**Receipt and delivery note** (`/sales/<id>`): after paying, the register links to the receipt
(narrow, like a till roll) and, for deliveries, an A4 delivery note (納品書: recipient, charges,
what to collect on delivery, carrier). Both print from the browser (the menu and buttons are
left off the paper), are in Japanese because they are for the customer, show ※ on 8% items,
the amount before tax and the tax per rate, and the store's registered number (T-number).
Anyone who can sell (`sale.create`) or has `sale.view` can open the papers of any sale, to
reprint one for a customer.

**Store details** (`/settings`, Owner only, `settings.manage`, migration 0015): company name
(Japanese and English), postal code, address, phone, email and T-number. The migration writes
the owner's confirmed values, so nothing needs seeding. Receipts read them from the database;
an empty T-number leaves that line off the paper. Changes are audited (before and after).

**Sales list** (`/sales`, needs `sale.view`: Owner, Admin and Staff; the permission is added by itself
when the server starts after a deploy): every sale,
newest first with infinite scroll. The search box suggests while typing (receipt number,
customer or recipient name, tracking number); filter by day (Japan time), payment, pickup /
delivery / delivery status and completed / cancelled. **Open** shows the receipt; for a
delivery, **Shipping** (`/sales/<id>/shipping`, needs `sale.create`) sets the carrier, tracking
number and status (preparing, shipped, delivered). The shipped and delivered times are kept,
and a wrong click can be corrected backwards. Each change is audited (`sale.shipping_update`).
Pickups and cancelled sales have no shipping page.

**Discounts (per tax rate, with a reason).** The register always has one discount box for each active tax
rate (for example 8% and 10%), each with None / ¥ / %, and shows what that rate can be discounted by (a rate with
nothing in the cart yet is shown but can't be used). A discount comes off everything of its rate: the products and,
at 10%, the delivery charges (parcel fees and COD fee), so a cashier can give free or cheaper shipping with a yen
discount in the 10% box (a percent discount is of products and charges together). **Every discount needs a reason**: a note box appears as soon as
a discount is typed and Pay stays off until it is filled in (the server refuses it too). The receipt and the
delivery note show one line per discounted rate ("値引き（8%対象）"); the reason is shown on screen only (behind the
**Reasons** button on the order page), kept in the audit log, and never printed. The discount is stored per rate (`sale_discounts`,
append-only like the lines) with the reason in `sales.discount_note`, and `sales.discount_amount` is the total.
Orders made before this had one discount on the whole receipt: they still print as before, and editing such a
COD order says the old discount can't be split by rate and starts without it. The Profit report spreads each rate's
discount over that rate's products and, at 10%, the delivery charges (only the products' share counts as profit). Migration `0024`.

**Giving items away free (¥0).** With `sale.free` (**Owner, Admin and Staff** by default), each cart
line has a **Free** button. A free line costs ¥0 but still comes off the stock; the order is a normal
one with a receipt number (even a whole order can be free: total ¥0, no cash to type). One reason is
required for the order (gift, for the manufacturer, or other) **and a note is always required**, whatever
the reason. Product prices are never
set to 0. The receipt marks free lines "無償" and prints the reason (gift, manufacturer, other); the note is shown on screen only (behind the **Reasons** button on the order page, never above the paper), never printed; the audit log gets `sale.create`
and a separate `sale.free` entry. The Sales report counts the order at ¥0 and the Profit report counts
the cost of what was given away as a loss. Migration `0020` adds it and grants the permission to
Admin and Staff.

**Changing the items of a cash-on-delivery order** (`/sales/<id>/edit`, needs `sale.edit`: **Owner and Admin**
by default). Only a completed, cash-on-delivery order that is still "Preparing" can be edited (never a pickup
or bank-transfer order, and not once it has shipped, unless it is set back to Preparing). The editor is the
register with the order's lines: add, remove, change quantities, mark lines free, change the discount and the
delivery charges. The customer and the delivery details stay. **Every line is priced again at today's prices**.
Saving works in one transaction: the version before is kept in `sale_revisions` (who, when, totals and lines, shown
as "Change history" on the order page), the stock moves only by the difference, and the order keeps its receipt
number with its revision counted up ("訂正済み" is printed on the receipt and delivery note). It is audited as
`sale.edit`. The database allows it only for such an order, only when the edit code names that sale
(`app.sale_edit`); every other change to a sale is still refused. Logic in `src/server/sales/edit.ts`
(migration `0021`).

**Cancelling a sale** (`/sales/<id>/cancel`, needs `sale.cancel`: **Owner, Admin and Staff** by default, so a
cashier can fix a mistake; the permission is added by itself on the first start after a deploy): a button on
the receipt page and on the register's "sale complete" screen. The **reason is required**. The sale is never
deleted: it stays on record marked cancelled with who, when and why (shown on screen, "取消済み" on the
printed paper), and every line goes back into stock as a normal **Return** stock movement ("Cancelled
2026-000123") in one transaction; stock that arrived in the meantime is not lost, a double click or two
people at once return it only once, and an `sale.cancel` audit entry lists the reason and what went back.
A delivery that has shipped or arrived can't be cancelled: set it back to Preparing first (the parcel came
back to the shop). Logic in `src/server/sales/cancel.ts`.

## Reports

Two separate screens, because the owner wants profit seen by nobody else. Both take a period of whole
days in Japan time (shortcuts: today, yesterday, this week, this month, last month, or any two dates,
up to 366 days) and leave **cancelled sales out of every figure** (they are only counted).

- **Sales report** (`/reports/sales`, permission `report.sales`: Owner and Admin by default, the Owner
  can give it to Staff on the Roles screen): total (tax included), number of sales, before tax, tax,
  average sale, discounts, delivery charges, **by day** (quiet days too), **by payment method**,
  **pickup vs delivery**, **by tax rate** (sales, tax and before-tax per rate, for accounting) and the
  top 10 products. **Download CSV** (`/api/reports/sales`): one row per day plus a total row, a column
  per tax rate and per payment method. There is no cost or profit figure anywhere in it.
- **Sales by Product** (`/reports/products`, menu: Reports → Sales by Product, permission
  `report.sales`): how many of each product were sold in the period, in the product's own unit
  (pieces, or kg; a pack counts what it holds), with the part given away free, the packs sold, the
  units sold inside sets, the number of receipts and the sales amount (before any discount on the whole
  sale). Sort by quantity, sales or SKU; search a product to see only it with its quantity for each day;
  at most 500 products are shown and the **Download CSV** (`/api/reports/products`) has all of them. No cost
  or profit figures. The Sales report's "top products" has a button that opens this page for the same period.
- **For the Manufacturer** (`/reports/manufacturer`, menu: Reports → For the Manufacturer, permission `report.sales`):
  for a period (Japan-time days) how many orders were made with the free reason "for the manufacturer" (Thai label
  เพื่อนำไปผลิต), how many different products went out in them and **how many of each** (in the product's own unit, a
  pack counts what it holds), plus the list of those orders with their notes and a link to each. Only the lines marked
  free count (a paid line in the same order does not); cancelled sales are left out. **Download CSV**
  (`/api/reports/manufacturer`) has one row per product. No cost or profit figures. Code: `src/server/reports/manufacturer.ts`.
- **Profit report** (`/reports/profit`, permission `report.profit`: **Owner only**; it can't be ticked
  for anyone else on the Roles screen, and the page also checks the Owner role itself, so even a
  changed database row can't open it). Profit before tax (the real profit) with its margin, and the
  tax-included figures next to it, by day and by product. It uses the product's **cost price as it was
  when the sale was made** (copied onto each sale line, `sale_items.unit_cost`, migration 0018), so
  changing a cost later never rewrites past profit. A discount is spread over the products and delivery charges of its tax
  rate (an older sale's single discount over all its lines); delivery charges are not part of the profit; a line whose product had **no cost price** is
  not counted (it would look like 100% profit) and the report says how many lines and how much. Cost
  is never sent to the register, receipts, lists or exports. Code in `src/server/reports/`.

Still to build: hardening before go-live (login rate limit, backups, security headers, monitoring).

## Cleaning test data before real use

Sales, stock history and the audit log are protected by the database (nothing can delete or
edit them, not even the app), so test data is removed with a one-time command run by hand,
never from the app. **Back up the database first** (Supabase dashboard → Database → Backups),
because this cannot be undone.

```bash
npm run db:reset-test-data -- --products=zero --delete-other-users=rachun.chom@gmail.com   # a dry run: lists what would happen
npm run db:reset-test-data -- --products=zero --delete-other-users=rachun.chom@gmail.com --confirm=<the host the dry run printed>
```

- `--products=` is required: `keep` (keep products and their stock; the stock history restarts with
  an "Opening stock after data reset" entry made by the Owner), `zero` (keep products, set every stock
  to 0, then load the real counts with Import products using `count` rows) or `delete` (delete the
  products and their special prices too; their photos stay in Supabase Storage).
- Customers are deleted unless you add `--keep-customers`.
- Users: all kept unless you add `--delete-other-users=<email of the Owner to keep>`, which deletes **every
  other user for good, profile and login** (the dry run lists exactly who). The one to keep must be an
  active Owner, otherwise it stops. Users can only be deleted together with the history they made, which is
  why this is part of the clean-up (the app itself only ever deactivates users).
- Always deleted: every sale (lines, tax lines, delivery charges), the receipt counter (the first real
  receipt is `2026-000001` again), all stock history and the **whole audit log, with no trace** (the
  clean-up itself is not recorded; this was the owner's choice).
- Never touched: the users you keep (and their logins), roles and permissions, tax rates, customer groups,
  categories and the store details (T-number).
- Without `--confirm` it only prints the database name and host and the row counts; it executes only
  when `--confirm` equals that host, so it can't run against the wrong database by accident
  (`.env.local` decides which database it is). It runs in one transaction, checks the result before
  saving, rolls back on any doubt and turns the protections back on. The password is never printed.
  Code: `src/db/maintenance/`.

## Audit log

The **Audit Log** screen (`/audit`, needs `audit.view`: **Owner only** by default; Admins had it
until migration 0017 took it away, because it shows the Owner's name next to what the Owner did; the
Owner can give it back on the Roles screen) is a read-only
list of everything recorded by `writeAuditLog`: failed sign-ins, product,
price, cost, stock, customer, category, tax rate and user changes. Newest first with
infinite scroll; filter by area, person, date (Japan days) and search text (SKU, email,
name ...). **Details** opens the before/after values, IP address and device. Entries can't
be edited or deleted (a database trigger rejects it). Secrets are never shown, and the
cost price only to people with `product.cost.view`. Every new action written with
`writeAuditLog` should get a plain-words label in `src/server/audit-view/describe.ts`
(an unlabelled action still shows, under its code).

## Customers

`/customers` lists customers with live search suggestions (name or phone;
ignores case, spaces, hyphens, and full-width digits). Each customer belongs to
one customer group, which decides the special prices they get. Phone is optional
and unique, stored without spaces or hyphens. Customers are deactivated, never
deleted. Editing needs `customer.manage` (Owner, Admin and Staff); adding a new customer needs
`customer.create` (Owner and Admin only; added by itself on the first start after a deploy);
viewing needs `customer.view`. Creating, editing, and changing a customer's group are written to
the audit log (a group change as its own `customer.group_change` entry).

## Roles and permissions

**Roles & Permissions** (`/roles`, Owner only, `role.manage`) is a table of checkboxes: one row per
permission, grouped by area, one column per role. Tick what Admin and Staff may do and press **Save**;
it applies at once (permissions are read on every page), and each change is audited
(`role.permissions_update`, with what was given and taken away). The Owner column is locked: the Owner
always has every permission. `role.manage` itself is Owner-only and can't be given to another role, so
nobody can hand themselves everything. Permissions marked "not used yet" belong to planned features.

**A new feature or page gets its permission automatically.** A permission is one line in
`src/db/seed/access-data.ts` (`PERMISSIONS`, with its Thai, Japanese and English name; the type won't
compile without them) plus, if Admin or Staff should have it by default, its code in `ROLES`. When the
server starts (`src/instrumentation.ts` → `syncAccessAtStartup`) the database is brought up to date:
the permission is created, given to the roles that have it by default (once, so what the Owner changed
is never reset), and always given to the Owner, who also holds every code-defined permission even before
that sync has run. It then shows up on the Roles screen by itself. No command to run, no migration.

## Users

`/users` (permission `user.manage`) creates and manages staff accounts. Owners
manage everyone; Admins manage Staff accounts only, so an Admin can't promote
themselves or touch an Owner. **Owner accounts are invisible to Admins** (the owner's decision): they
are left out of an Admin's list, name and email included, and an Owner's edit page is "not found" for
them (`canSeeUser`, `listUsers(actor)`). The owner's display name can still appear in the Audit Log
as the person who did something. You can't change your own role or deactivate
yourself, and there is always at least one active Owner. Users are deactivated,
never deleted: deactivating blocks access at once and bans the login.

**Nobody but the user ever sets or sees a password.** Creating a user makes the
account through the Supabase Auth admin API (needs `SUPABASE_SECRET_KEY`) with no
password at all, and emails the user (in their language, English second) a
one-time link to set their own. If the link can't be created or the email can't be
sent, the account is not created. A user whose link expired uses "Forgot
password?" on the login page. Any signed-in user can also change their password
from "Change password" in the sidebar (it asks for the current password and signs
other devices out).

Sending email needs SMTP settings in the environment (see `.env.example`):
`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`. Any provider
works (Resend, SendGrid, Amazon SES, ...); set them in Vercel too and mark the
password Sensitive. Create, edit, role change, and deactivate/reactivate are
written to the audit log.

## Current status

The repository contains the application foundation, the user/role/permission/audit
database schema, staff login with route protection, and screens for tax rates,
customer groups, categories, products (with photos and opening stock), and stock
in/adjustments with history and file import, customers, an audit log screen, user management, and password setup/reset.
POS and orders
have not yet been implemented.

Planned next: POS.

Business rules and sensitive values (including prices and tax calculations)
must remain on the server. Protect internal operations with
authentication and authorization before adding operational data or actions.
See [Data exposure rules](./AGENTS.md#data-exposure-rules): return only the
data the UI needs, and never send sensitive data to the client.

See [the system specification](./system_specification_and_implementation_guide.md)
for the planned modules and requirements.
