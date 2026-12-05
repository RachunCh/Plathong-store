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
afterwards is kept.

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
whole yen, there is no cost price, and a price is never zero (free items use an
explicit free sale mode). These tables have RLS enabled with no policies, so they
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
check. Login, failed login, and logout are written to `audit_logs`.

### Forgot password

"Forgot password?" on the login page opens `/forgot-password`, which asks for the
account email. The answer is always the same message, so it can't be used to find
out who has an account, and the email is only sent to an active staff account.
The emailed link opens `/reset-password/confirm`, where the user presses
**Continue** (so mail scanners that open links can't use up the one-time link).
After that, `/reset-password` accepts a new password (min 12 characters, different
from the old one); it can only be reached through a confirmed link, and saving
signs the user out on every device. The request and the completed reset are
written to the audit log (the password never is).

**Supabase setup this needs** (Dashboard → Authentication):

1. **URL Configuration:** set **Site URL** to the live address (for example
   `https://www.plathong-asian-food.app`) and add it under **Redirect URLs**
   (`https://www.plathong-asian-food.app/**`).
2. **Emails → Templates → Reset Password:** make the link
   `{{ .SiteURL }}/reset-password/confirm?token_hash={{ .TokenHash }}&type=recovery`
   (this works from any device or browser).
3. **SMTP Settings:** configure a custom SMTP provider. Supabase's built-in email
   service is heavily rate-limited and only delivers to your own team members, so
   staff would not receive reset emails without it.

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

`/products/[id]/stock` shows a product's stock and its history (anyone who can
view products). With the `inventory.adjust` permission you can record a **stock
in** (adds to the stock) or an **adjustment** (sets the stock to the counted
quantity, a reason is required). Stock never goes below zero, the product row is
locked while it changes, every change is added to the append-only
`stock_movements` history, and is written to the audit log. The product list can
be filtered to low-stock and out-of-stock products.

## Customers

`/customers` lists customers with live search suggestions (name or phone;
ignores case, spaces, hyphens, and full-width digits). Each customer belongs to
one customer group, which decides the special prices they get. Phone is optional
and unique, stored without spaces or hyphens. Customers are deactivated, never
deleted. Creating and editing needs `customer.manage` (Owner, Admin and Staff);
viewing needs `customer.view`. Creating, editing, and changing a customer's group are written to
the audit log (a group change as its own `customer.group_change` entry).

## Users

`/users` (permission `user.manage`) creates and manages staff accounts. Owners
manage everyone; Admins manage Staff accounts only, so an Admin can't promote
themselves or touch an Owner. You can't change your own role or deactivate
yourself, and there is always at least one active Owner. Users are deactivated,
never deleted: deactivating blocks access at once and bans the login.

**Passwords are never set by an admin.** Creating a user makes the account through
the Supabase Auth admin API (needs `SUPABASE_SECRET_KEY`) with a random initial
password that the system emails to the user (in their language, English second).
Nobody else sees it, and it is never logged. At the first login the user is sent to
`/change-password` and can't use anything else until they choose their own
password (min 12 characters). If the email can't be sent, the account is not
created. Any signed-in user can change their password later from "Change
password" in the sidebar (it asks for the current password and signs other devices
out), and "Forgot password" on the login page covers a lost one.

Sending email needs SMTP settings in the environment (see `.env.example`):
`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`. Any provider
works (Resend, SendGrid, Amazon SES, ...); set them in Vercel too and mark the
password Sensitive. Create, edit, role change, and deactivate/reactivate are
written to the audit log.

## Current status

The repository contains the application foundation, the user/role/permission/audit
database schema, staff login with route protection, and screens for tax rates,
customer groups, categories, products (with photos and opening stock), and stock
in/adjustments with history, customers, user management, and password reset.
POS and orders
have not yet been implemented.

Planned next: import stock from an Excel/CSV file (see the system specification,
section A), the audit log
screen, and POS.

Business rules and sensitive values (including prices and tax calculations)
must remain on the server. Protect internal operations with
authentication and authorization before adding operational data or actions.
See [Data exposure rules](./AGENTS.md#data-exposure-rules): return only the
data the UI needs, and never send sensitive data to the client.

See [the system specification](./system_specification_and_implementation_guide.md)
for the planned modules and requirements.
