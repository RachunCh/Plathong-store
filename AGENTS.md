<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Data exposure rules

Applies to Server Components, Server Actions, Route Handlers, and any data
passed to Client Components.

- **Return only what the UI needs.** Select specific columns and map results to
  a small response shape (DTO). Never return a whole database row, `select *`,
  or an ORM object "just in case", and never over-fetch and filter on the client.
- **Never return sensitive data to the client.** This includes password or token
  values, API keys, the service-role key, `DATABASE_URL`, internal IDs or fields
  the user has no permission to see, raw audit log data, other users' personal
  data (phone, address), customer-group special prices the user is not
  entitled to see, and product cost prices (`product.cost.view`).
- **Decide visibility on the server.** Check the caller's permission (for
  example `product.price.edit`) and omit restricted fields entirely, rather than
  sending them and hiding them in the UI.
- **Keep secrets server-side.** Do not use the `NEXT_PUBLIC_` prefix for secrets,
  and import `server-only` in modules that touch the database or secrets.
- **Props are public.** Anything passed from a Server Component to a Client
  Component is sent to the browser; pass only the fields that component renders.
- **Errors must not leak details.** Return generic messages to the client and log
  the details on the server.

## Search inputs: live suggestions

Every search box (products, customers, orders, and so on) must show a suggestion
popup that updates as the user types, so staff can pick a result instead of
typing the whole value. Use `SearchCombobox` (`src/components/search-combobox.tsx`)
with a Route Handler like `src/app/api/products/suggest/route.ts`, and the
matching helper in `src/server/products/search.ts` as the model; the product
search in `src/app/(app)/products/product-search.tsx` is the reference.

- **Suggest while typing.** Show a dropdown of matches after a short pause
  (debounce about 200 ms, starting from 1-2 characters) and update it on each
  change. Cancel or ignore stale responses so results never show out of order.
- **Make choosing easy.** Support mouse, touch, and keyboard (arrow keys to move,
  Enter to select, Esc to close). Highlight the matched text and show enough
  context to tell similar items apart (for example SKU, Thai and Japanese name,
  price, stock). Use the combobox/listbox ARIA pattern for accessibility.
- **Search the way staff type.** Match across Thai name, Japanese name, SKU, and
  barcode, ignoring case, spaces, and full-width/half-width differences. Keep
  empty-result and loading states clear.
- **Keep it fast and small.** Run the search on the server, limit results (about
  8-10), and index the searched columns. Do not load the whole list into the client.
- **Follow the data exposure rules.** Suggestions are fetched through a Server
  Action or Route Handler that checks permissions first and returns only the
  fields the popup renders (never restricted fields unless the user has the
  permission).

## Tests are part of every change (required)

A feature or bug fix is **not done** until its tests are written and passing. Do
this every time, without being asked:

1. **Bug fix: write the regression test first.** Reproduce the bug in a test, see
   it fail, then fix it. Put it next to the related tests.
2. **New feature: add tests in the same change.** Unit tests (`tests/unit`) for
   validation/pure logic; database tests (`tests/integration`) for services,
   permissions and migrations (real PostgreSQL); browser tests (`tests/e2e`) for
   what a person does on the screen, including the unhappy path (invalid input,
   duplicates, no permission, a failed save followed by a retry).
3. **Run before saying done:** `npm test` (fast) and the Playwright specs for the
   screens you touched (`npx playwright test tests/e2e/<name>.spec.ts`); run the
   whole `npm run test:all` before a release or when shared code changed
   (`form-controls`, auth, `messages.ts`, `db`).
4. New screens must follow the existing e2e patterns (`tests/e2e/helpers.ts`:
   `reset`, `loginAs`, `addProduct`, `button`, `expectMessage` ...).

Rules for tests: they never read `.env*` and never touch a real database, Supabase
or mail server; the harness starts a throw-away PostgreSQL and fake Supabase/SMTP
servers on `127.0.0.1` (`tests/support`). Prefer `expectMessage`/`expect.poll`
over fixed sleeps. Use `:visible` selectors (Next keeps the previous page hidden in
the DOM). Interactive controls must stay testable by role (`role=switch`,
`role=radio`) rather than relying on native form-reset behavior.

## Feature structure (follow for every new screen)

Customers and tax rates are the reference implementations (`src/server/customers`,
`src/server/tax-rates`, `src/app/(app)/customers`, `src/app/(app)/tax-rates`).

**Screen layout (every list-and-edit screen follows the product list):** the list
page is a table with one **Edit** button per row, a green **+ Add** button above it
and a green banner after a save (`?saved=created|updated`); adding and editing each
have their own page (`/x/new`, `/x/[id]`) with one form, **Save** and **Cancel** side
by side, and a `StatusToggle` for active/inactive. Never put a Save button on every
row or card. **Long lists use infinite scroll, not Previous/Next:** the page renders
the first batch, and `<InfiniteRows>` (`src/components/infinite-rows.tsx`, inside
`<tbody>`, with `key={renderKey()}`) loads the next batches from a `load-more.tsx`
Server Action that checks the permission, re-validates the filters with the shared
`parse*Filter`, and returns rows rendered by the same row component as the first page
(see products, customers, stock history). Use a stable `order by` with an
id tie-break. **A list that has an order is arranged by drag and
drop, with no order-number field** (`@dnd-kit`; see `sortable-categories.tsx` and
`saveCategoryOrder`): a handle on each row, the order saved when the row is dropped
(and put back with an error if saving fails), new items added at the end, and the whole
list shown at once (dragging needs every row). Do not call `revalidatePath` in such an
action: it re-renders the open page and resets the list. The save action redirects back to the list; the edit page passes
`updatedAt` as the form `key` and the action revalidates `/x/[id]`, so a reopened
form never shows old values.

- **`src/server/<feature>/schema.ts`**: zod validation. Error messages are codes
  from `src/server/messages.ts`, never raw text.
- **`service.ts`**: database logic and business rules only (no Next.js imports),
  returning `{ ok: true, ... }` or `{ ok: false, error }`. Keep it testable on its
  own against a temporary Postgres.
- **`actions.ts`** (`"use server"`): start with `guard(permission)` from
  `action-helpers.ts`, validate, call the service, write an audit log
  (`writeAuditLog`, with before/after), then `revalidatePath`. Return a
  `FormState`; echo the submitted `values` on error so the form keeps them (never
  passwords).
- **Pages** (`src/app/(app)/<feature>/page.tsx`): call `requireUser()` and check
  `hasPermission`, showing `<NoAccess>` otherwise. The layout and menu are not an
  access check. Pass only the fields a client form renders.
- **Text:** the user's language (Thai or Japanese) first, English always second.
  Server-rendered pages hold their own text; do not import helper functions from a
  `"use client"` file into a server component.
- **Keep screens uncluttered:** do not put explanatory paragraphs on the page.
  Page descriptions go in the `info` field of the menu entry in
  `src/app/(app)/nav.ts` (shown in the ⓘ icon next to the page title), and longer
  field or button hints use `<InfoTip>` (`src/components/info-tip.tsx`) or the
  `info` prop of `TextField`. Keep only short labels and validation errors visible.
- **Buttons:** Log in and Log out use the pill style (round white icon cap, glossy
  colored body) via `pillClasses` + `PillContent`. All other buttons are compact
  rounded rectangles with a soft gradient, from `buttonClasses` in
  `src/components/pill-button.tsx` (use `SubmitButton` in forms). Colors carry
  meaning: `success` (green) for add, `primary` (indigo) for save, `danger` (red)
  for delete, `search` (blue) for search/filter. Form buttons are 28px tall and inputs are 40px; a button placed beside
  an input is offset `mt-[1.875rem]` so it stays centered on the field. Do not
  hand-style new buttons.
- **Receipts and delivery notes** (`/sales/[id]`, `src/app/(app)/sales/[id]/documents.tsx`):
  the papers are for the customer, so their labels are Japanese (Thai product names under the
  Japanese ones); on-screen buttons stay Thai/Japanese + English. The store's name, address and
  T-number come from `store_settings` (`getStoreDetails`), never from code. Anything that hides
  on paper uses `print:hidden`. `getReceipt(id)` returns only printed fields; anyone with
  `sale.create` or `sale.view` can open any sale.
- **Product import** (`src/server/stock-import`): the downloadable template (`src/app/api/stock/import/template/route.ts`)
  defines the file format; a new column goes in the template, `parse.ts` aliases, `plan.ts` rules and the
  preview together. An existing product is never edited by the file (only its stock); creating a product
  needs `product.manage` + `product.price.edit`, checked with the same rules as the Add product form.
- **Note for the customer** (`sales.print_note`, `printNote` in the checkout/edit requests, migration 0026): an optional free text (<= 300)
  from the register, printed on the A4 delivery note left of the totals (`documents.tsx`, `data-testid="print-note"`). It changes only with a
  COD edit (`protect_sales` allows `print_note` then; the revision snapshot keeps the old one). The discount and free notes stay on screen only.
- **Camera scanner** (`src/components/camera-scanner.tsx`, `src/lib/{barcode-decode,scan-gate,camera}.ts`): optional, added to a
  search box with `<SearchCombobox scanLang={lang} onEnter=... />` (needs `onEnter`; POS and Receive Stock have it). It reuses the
  box's Enter lookup, so a new screen only passes `scanLang`. Keep the 1.2 s duplicate gate, the typed-code fallback and the
  bilingual error messages; the AudioContext is created inside the tap (iOS). A form field gets it with `<TextField scanLang={lang} />` (one scan fills the field, no Keep scanning box; hidden when the field is read-only). Tests fake the camera with a canvas stream
  (`tests/e2e/camera-scanner.spec.ts`, `tests/support/ean13.ts`).
- **Price update from a file** (`src/server/price-update`, page `/products/prices`, export `/api/products/prices/export`):
  the export has only SKU, names (read only), tax rate, price, cost, pack price and group prices of active products. An
  empty cell or a missing column changes nothing; all or nothing, re-checked inside the transaction on confirm. The tax
  column needs `product.manage` and the cost column `product.cost.edit`+`.view` in both the export and the import (a file
  with a column the person may not import is refused, never silently ignored). A new price field goes in `columns.ts`,
  `parse.ts`, `plan.ts`, `export.ts` and the preview together. Group prices and pack group prices are one column per customer group each (`Group price:` / `Pack group price:` headers).
- **Cancelling a sale** (`src/server/sales/cancel.ts`, `sale.cancel`, Staff included): a reason is required, the sale
  row is locked first, lines return to stock as `return` movements in the same transaction, a sale is cancelled
  once, shipped/delivered deliveries must go back to `preparing` first. Never delete a sale.
- **Test-data clean-up** (`src/db/maintenance/reset-test-data*.ts`, `npm run db:reset-test-data`): the only code
  allowed to lift the append-only protections (sales, stock history, audit log). Dry run by default,
  `--confirm=<host>` to run, one transaction with a safety check, never exposed in the app. Keep it that way.
- **A screen that shows a result in its own state ("sale done", "stock received", "changes saved", an import result)
  must start fresh on every visit.** Next.js keeps the page you left and brings its React state back when you open
  it again from the menu. Rule: the page passes `key={renderKey()}` (`src/lib/render-key.ts`) to the client
  component, and the server action does NOT call `revalidatePath` (it re-draws the open page, which would replace
  the result screen with a fresh empty one). Pages are rendered fresh on every visit, so other lists stay current.
  Add an e2e that opens the screen again by CLICKING the menu (a full `page.goto` hides the problem) and check the
  test fails without the key. Already done: POS, Receive Stock, Import products, Edit order (keyed by revision).
- **Menu** (`src/app/(app)/nav.ts`, `src/components/nav-links.tsx`): Dashboard, POS and Sales stand alone; every other
  page belongs to a section in `GROUPS` (Products, Customers, Reports, Settings; Dashboard, POS and Sales stand alone at the top). A new page needs a `NAV`
  entry (permission, info text) AND a place in `GROUPS` (and an icon in `ICON_PATHS`), or it lands at the end
  of the menu with no section. Sections are foldable (kept in the browser), start open, and the section of
  the current page is open; a section with one visible entry shows just the entry.
- **Permissions** (`src/db/seed/access-data.ts`): a new page, feature or button gets a permission by adding ONE line to
  `PERMISSIONS` (code `module.action`, Thai/Japanese/English names, module heading in `MODULE_LABELS`) and listing it in
  `ROLES` for the roles that should have it by default. Nothing else: the server syncs it at start-up
  (`syncAccessAtStartup`), the Owner always has it, and the Roles screen shows it. Check it on the server in the page
  (`hasPermission`) and the action (`guard`), and in `nav.ts` for the menu. Owner-only ones go in `OWNER_ONLY_PERMISSIONS`.
  Don't add a migration or ask the user to run `db:seed` for a permission.
- **Reports** (`src/server/reports/`): the Sales report and Sales by Product (`products.ts`, quantities in product units: `quantity * coalesce(pack_contents, 1)`) have NO cost or profit data (a test checks the JSON for it);
  the Profit report is Owner only (`report.profit` in `OWNER_ONLY_PERMISSIONS`, plus an explicit Owner-role check in
  the page). `sale_items.unit_cost` (the cost at the time of sale) is SENSITIVE: never select it outside
  `reports/profit.ts`, never put it on a receipt, list, quote, export or audit entry. Cancelled sales are excluded.
  A product's cost price is **required** (0 allowed) in the product form, schema and import; creating a product
  (form or import) needs `product.cost.edit` as well as `product.price.edit`, and import logs a separate
  `product.cost_update` audit entry per created product (cost never in `product.create`).
- **Sales list** (`/sales`, `src/server/sales/list.ts`): `sale.view` to look, `sale.create` to
  change shipping. Filters go through `parseSaleFilter`; the search suggests via
  `/api/sales/suggest`. Only list fields are returned (no phone or address).
- **Packs** (a product's second price: `product_packs`, names in `pack_names` managed at `/pack-names`,
  `src/server/products/pack.ts`): a cart/sale line is a product plus an optional `packId`
  (`src/server/sales/lines.ts`: merge by `lineKey`, `stockMilli`); `quantity` counts packs and the
  stock taken is quantity x contents, summed per product (loose + packs share one stock, one stock
  movement per product, also when cancelling). Check pack rules BEFORE writing inside a transaction
  (returning an error does not roll back). Pack barcodes must stay apart from product barcodes (form,
  import). Pack data on sale lines is a snapshot with no foreign key (sale_items are append-only).
  Loose pieces auto-bundle into packs (`bundles.ts` `bundleSplit`, used by both `quoteSale` and `priceSale`, so they
  can never differ); a new price rule must be changed in both places and covered by `pack-sales.test.ts`.
  Reports and cancel count in the product's own unit (`quantity * coalesce(pack_contents, 1)`).
  The import template (`src/app/api/stock/import/template/route.ts`), `parse.ts`, `plan.ts` and the
  preview must be updated whenever a product field is added (the pack columns were); the Example sheet
  rows are tested to be valid.
  Test data for packs: `addPack` in `tests/support/fixtures.ts` and `tests/e2e/helpers.ts`.
- **Product sets** (`product_sets` + `product_set_items`, `/sets` with `product.manage`, `src/server/sets/*`): a
  cart/request carries `sets: [{ setId, quantity }]` NEXT TO `lines` (never a price; `src/server/sales/sets.ts`
  `mergeSets`/`loadSets`). `priceSale` and `quoteSale` both expand a set into one priced line per product at the set's
  price (`price_source = 'set'`; no group price, no auto pack price, never free, whole products only) and add its
  products to the stock check/locks; `editSale` must lock a set's products too. A sale line keeps `set_id`/`set_name_*`/
  `set_count` as a snapshot with no foreign key, `quantity` = what one set holds x `set_count`, and the unique line index
  includes `set_id`. A change to set pricing must be made in both `quote.ts` and `checkout.ts` and covered by
  `tests/integration/set-sales.test.ts`. The register search (`/api/products/suggest-sale`) returns sets (`kind: "set"`)
  first, then products. Test data: `addSet` in `tests/support/fixtures.ts` and `tests/e2e/helpers.ts`.
- **Editing a COD order** (`src/server/sales/edit.ts`, `edit-load.ts`, `edit-actions.ts`, `sale.edit`): the ONLY way a
  sale's lines or amounts change after it is made. It is done in one transaction that first locks the sale, saves the
  old version in `sale_revisions`, calls `set_config('app.sale_edit', <id>, true)` (the DB triggers in migration 0021 allow
  deleting that sale's lines and changing its amounts only then, and only for completed + COD + preparing), re-prices with
  `priceSale` (shared with checkout; `giveBack` counts the order's own stock as available) and writes lines with
  `writeSaleLines`. Never loosen the triggers elsewhere. Receipts/notes show `revision` ("訂正済み").
- **Parcels** (`sale_parcels`, `delivery.ts`: `Parcel`, `groupParcels`, `MAX_PARCELS = 20`): the register's home delivery sends
  `parcels: [{ kind: freeze|cool|normal, deliveryFee, extraFee }]` (extraFee only for cool/freeze, both fees whole yen >= 1)
  next to `fees` (the register sends only the optional COD fee, `cod`, when a delivery is paid by COD; the server still accepts shipping/cool/cod for old data and tests).
  Both fees are 10% charge lines in `calculateSale` (the 10% discount covers them) (`priceSale` and `quoteSale` must stay in step),
  `writeSaleLines` writes the rows, `editSale` deletes/rewrites them and snapshots them, `loadEditableOrder` turns an old
  shipping + cool fee into one parcel. Reports add the parcels' fees to the delivery charges. The documents render
  them with `ParcelRows` (grouped and merged by `groupParcels`). Check constraints must treat NULL explicitly
  (`is not null and`), a NULL passes a CHECK. Any new sale_* table must be added to `reset-test-data.ts`.
- **Discounts are per tax rate** (`calc.ts`: `Discount = none | { type: "rates", rates: [{ rate, type: amount|percent, value }] }`,
  keyed by the tax percentage; `sale_discounts` rows, append-only, + `sales.discount_note`): a discount comes off everything
  of that rate, the 10% delivery charges included (so shipping can be discounted), the rate must have something in the sale (base > 0), and
  EVERY discount needs a non-blank `discountNote` (`prepareRequest` -> `discount_reason_required`; the register blocks
  Pay too). `quoteSale` returns `rates` (the register always draws a box for every active rate, from the `discountRates` prop; base 0 = disabled) and drops a discount for a rate that just left
  the cart; the checkout is strict. `writeSaleLines` writes the rows, `editSale` deletes/rewrites them and snapshots them in
  `sale_revisions`. The note is never printed. The Profit report uses the per-rate rows (legacy sales without rows fall
  back to the whole-receipt share).
- **Free (¥0) lines** (`sale.free`, Owner/Admin/Staff by default): a cart line carries `free: true`; the
  server prices it at 0 (`price_source = 'free'`, `calc.ts` `free`), needs a sale-level reason AND a non-blank note
  (`src/server/sales/free.ts`), checks the permission in `checkoutSale` (not only in the UI), still
  deducts stock and snapshots the cost. A free and a paid line of one product are two lines
  (`lineKey`). Fully free sales have subtotal 0 and no tax lines; guard divisions by `s.subtotal`.
- **Register (POS):** the browser never decides money. `/pos` sends product ids and
  quantities only; `quoteCart` (display) and `checkoutSale` (pay) both read prices through
  `src/server/sales/cart.ts`. A search box that takes scanner input must empty itself on
  Enter and look the code up in the background (`SearchCombobox` `onEnter`), or the next scan
  can be lost; keep the cart in a ref so quick scans see the latest cart.
- **Money and tax:** prices are tax-included whole yen and never zero; a tax rate's
  percentage is locked once products use it. Tax is taken out of the tax-included amount
  once per rate per receipt and rounded to the **nearest yen**, halves up (`src/server/sales/calc.ts`). Only
  products flagged sold by weight have decimal quantities (up to 3); all the rest are
  whole numbers. Quantity columns are `numeric(12,3)` read as numbers, so raw SQL in
  tests needs `::float`. **Weighed products** (vegetables, meat): the product price is **per kg**,
  tax-included, the quantity is the weight in kg, the line is price x weight rounded to the yen, and
  stock is in kg. At the register the weight line starts empty (the cursor goes to its weight box,
  nothing can be paid until it is typed), Enter returns to the search box, a second scan of the same
  product goes back to the weight box instead of adding 1, and several bags can be typed as
  `0.435+0.52` (`src/lib/quantity.ts`). Receipts show `0.435 kg x ¥200/kg` (`sale_items.sold_by_weight`
  is a copy made at sale time) and the audit entry of a sale lists the weights (`weights`).

