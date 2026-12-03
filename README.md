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

### First-time setup

1. In Supabase → **Authentication → Sign In / Providers**, turn **off** "Allow new
   users to sign up". Staff accounts are created by an Owner only.
2. In Supabase → **Authentication → Sessions**, set an **inactivity timeout**
   (Pro plan) so idle staff are signed out automatically.
3. Add `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (and `SUPABASE_SECRET_KEY`
   locally) to `.env.local`; add the first two to Vercel (see `.env.example`).
4. Create the first Owner (prompts for email, name, and a hidden password):

```bash
npm run db:create-owner
```

## Current status

The repository contains the application foundation, the user/role/permission/audit
database schema, and staff login with route protection. Retail workflows
(products, tax, sales, orders) have not yet been implemented.

Business rules and sensitive values (including prices and tax calculations)
must remain on the server. Protect internal operations with
authentication and authorization before adding operational data or actions.
See [Data exposure rules](./AGENTS.md#data-exposure-rules): return only the
data the UI needs, and never send sensitive data to the client.

See [the system specification](./system_specification_and_implementation_guide.md)
for the planned modules and requirements.
