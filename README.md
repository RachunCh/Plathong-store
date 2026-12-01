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
npm run db:seed      # idempotent: permissions, roles, default role grants
npm run db:generate  # create a migration after changing src/db/schema
```

Schema lives in `src/db/schema`. Users sign in with Supabase Auth;
`user_profiles` links each auth user to one role. Roles map to permissions
through `role_permissions`. `audit_logs` is append-only (enforced by a trigger);
rows older than 1 year are removed daily by `public.purge_audit_logs()`, scheduled
with `pg_cron` at 03:00 JST. If `pg_cron` is not enabled when migrating, enable it
in Supabase (Integrations → Cron) and re-run the schedule from
`drizzle/0002_audit_logs_retention.sql`.

## Current status

The repository contains the application foundation, a bilingual placeholder
page, and the user/role/permission/audit database schema. Authentication flows
and retail workflows have not yet been implemented.

Business rules and sensitive values (including prices, tax calculations, and
cost data) must remain on the server. Protect internal operations with
authentication and authorization before adding operational data or actions.
See [Data exposure rules](./AGENTS.md#data-exposure-rules): return only the
data the UI needs, and never send sensitive data to the client.

See [the system specification](./system_specification_and_implementation_guide.md)
for the planned modules and requirements.
