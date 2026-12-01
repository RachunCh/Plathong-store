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
- **Never return sensitive data to the client.** This includes cost prices,
  profit margins, password or token values, API keys, the service-role key,
  `DATABASE_URL`, internal IDs or fields the user has no permission to see,
  raw audit log data, and other users' personal data.
- **Decide visibility on the server.** Check the caller's permission (for
  example `product.cost.view`) and omit restricted fields entirely, rather than
  sending them and hiding them in the UI.
- **Keep secrets server-side.** Do not use the `NEXT_PUBLIC_` prefix for secrets,
  and import `server-only` in modules that touch the database or secrets.
- **Props are public.** Anything passed from a Server Component to a Client
  Component is sent to the browser; pass only the fields that component renders.
- **Errors must not leak details.** Return generic messages to the client and log
  the details on the server.

