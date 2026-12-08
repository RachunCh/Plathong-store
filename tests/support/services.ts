// Everything the browser tests need besides the app itself, in one process:
//   - a real PostgreSQL (embedded-postgres) (real migrations + base seed) the app connects to
//   - a fake Supabase Auth (login, sessions, recovery links, admin API) and fake
//     Storage (photo upload) on the SUPABASE_URL port
//   - a fake SMTP server that keeps every email for the tests to read
//   - control endpoints (/_reset, /_sql, /_user, /_mails, ...) used by the tests
//
// It only ever listens on 127.0.0.1 and never reads .env files, so a test can't
// reach a real database, login service or mail server.
import crypto from "node:crypto";
import http from "node:http";
import { simpleParser } from "mailparser";
import { SMTPServer } from "smtp-server";
import { Pool, types } from "pg";
import { createDatabase, dbFromPool, startPostgres, type TestPostgres } from "./postgres";
import { applyMigrations, resetAndSeed, type Db } from "./seed-base";

// Quantities are numeric columns; hand them to the tests as numbers, like the app does.
types.setTypeParser(1700, (value) => Number(value));

const DB_PORT = 54329;
const CONTROL_PORT = 54400;
const SMTP_PORT = 2525;

let postgres: TestPostgres;
let db: Db;

// ---- fake SMTP -------------------------------------------------------------
type Mail = { to: string; subject: string; text: string };
let mails: Mail[] = [];

const smtp = new SMTPServer({
  authOptional: true,
  disabledCommands: ["STARTTLS", "AUTH"],
  // Mail to this address is refused, to test what happens when sending fails.
  onRcptTo(address, _session, callback) {
    callback(address.address === "fail@x.test" ? new Error("550 mailbox unavailable") : null);
  },
  onData(stream, _session, callback) {
    simpleParser(stream)
      .then((parsed) => {
        mails.push({ to: parsed.to && !Array.isArray(parsed.to) ? parsed.to.text : "", subject: parsed.subject ?? "", text: parsed.text ?? "" });
        callback();
      })
      .catch(callback);
  },
});

// ---- fake Supabase Auth ----------------------------------------------------
const passwords = new Map<string, string>();
const recoveryTokens = new Map<string, { email: string; used: boolean }>();
const revokedSessions = new Set<string>();
const issuedSessions = new Map<string, Set<string>>();
let adminCalls: { op: string; email?: string; hasPassword?: boolean }[] = [];

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const userByEmail = async (email: string) => (await db.query("select id, email from auth.users where email = $1", [email]))[0];
const userById = async (id: string) => (await db.query("select id, email from auth.users where id = $1", [id]))[0];

function sessionFor(user: Record<string, unknown>) {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    aud: "authenticated", exp: now + 3600, iat: now, sub: user.id, email: user.email,
    role: "authenticated", session_id: crypto.randomUUID(),
  };
  const set = issuedSessions.get(user.id as string) ?? new Set<string>();
  set.add(claims.session_id);
  issuedSessions.set(user.id as string, set);
  return {
    access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64(claims)}.sig`,
    token_type: "bearer", expires_in: 3600, expires_at: now + 3600,
    refresh_token: crypto.randomUUID(),
    user: {
      id: user.id, aud: "authenticated", role: "authenticated", email: user.email,
      app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString(),
    },
  };
}

function claimsOf(request: http.IncomingMessage): { sub: string; session_id: string } | null {
  const token = (request.headers.authorization ?? "").replace("Bearer ", "");
  try {
    return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
  } catch {
    return null;
  }
}

async function readBody(request: http.IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function resetAll() {
  await resetAndSeed(db);
  passwords.clear();
  recoveryTokens.clear();
  revokedSessions.clear();
  issuedSessions.clear();
  adminCalls = [];
  mails = [];
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://x");
  const path = url.pathname;
  const raw = await readBody(request);
  const text = raw.toString("utf8");
  const isJson = (request.headers["content-type"] ?? "").includes("json");
  const body: Record<string, unknown> = isJson && text ? JSON.parse(text) : {};

  const send = (status: number, payload?: unknown) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(payload === undefined ? "" : JSON.stringify(payload));
  };

  try {
    // ---- control endpoints used by the tests ----
    if (path === "/_health") return send(200, { ok: true });
    if (path === "/_reset") { await resetAll(); return send(200, { ok: true }); }
    if (path === "/_sql") {
      const { q, params } = body as { q: string; params?: unknown[] };
      return send(200, await db.query(q, params));
    }
    if (path === "/_mails") {
      if (request.method === "DELETE") mails = [];
      return send(200, mails);
    }
    if (path === "/_admin_calls") return send(200, adminCalls);
    if (path === "/_user") {
      const { email, name, role, lang, password, active } = body as {
        email: string; name?: string; role?: string; lang?: string; password?: string; active?: boolean;
      };
      const id = crypto.randomUUID();
      const isActive = active ?? true;
      await db.query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
      await db.query(
        `insert into user_profiles (id, display_name, preferred_language, role_id, is_active, deactivated_at)
         values ($1, $2, $3, (select id from roles where code = $4), $5, $6)`,
        [id, name ?? "Test User", lang ?? "th", role ?? "staff", isActive, isActive ? null : new Date().toISOString()],
      );
      passwords.set(email, password ?? "test-password-1234");
      return send(200, { id, email });
    }
    if (path === "/_password") {
      return send(200, { password: passwords.get(String((body as { email: string }).email)) ?? null });
    }

    // ---- fake Supabase Auth ----
    if (path === "/auth/v1/token") {
      const { email, password } = body as { email: string; password: string };
      const user = await userByEmail(email);
      if (!user || !passwords.has(email) || passwords.get(email) !== password) {
        return send(400, { error_code: "invalid_credentials", msg: "Invalid login credentials" });
      }
      return send(200, sessionFor(user));
    }
    if (path === "/auth/v1/user") {
      const claims = claimsOf(request);
      if (!claims || revokedSessions.has(claims.session_id)) return send(401, { error_code: "bad_jwt", msg: "invalid token" });
      const user = await userById(claims.sub);
      if (!user) return send(401, { error_code: "bad_jwt", msg: "no such user" });
      if (request.method === "PUT" && body.password) {
        const email = user.email as string;
        if (passwords.get(email) === body.password) {
          return send(422, { code: 422, error_code: "same_password", msg: "New password should be different from the old password." });
        }
        passwords.set(email, String(body.password));
      }
      return send(200, sessionFor(user).user);
    }
    if (path === "/auth/v1/logout") {
      const claims = claimsOf(request);
      const scope = url.searchParams.get("scope");
      if (claims && (scope === "global" || scope === "others")) {
        for (const id of issuedSessions.get(claims.sub) ?? []) {
          if (scope === "global" || id !== claims.session_id) revokedSessions.add(id);
        }
      }
      return send(204);
    }
    if (path === "/auth/v1/verify") {
      const token = recoveryTokens.get(String(body.token_hash));
      if (!token || token.used || body.type !== "recovery") {
        return send(403, { error_code: "otp_expired", msg: "Email link is invalid or has expired" });
      }
      token.used = true;
      return send(200, sessionFor((await userByEmail(token.email))!));
    }
    if (path === "/auth/v1/admin/generate_link") {
      const email = String(body.email);
      if (email === "nolink@x.test") return send(500, { msg: "generate link failed" });
      const user = await userByEmail(email);
      if (!user) return send(404, { error_code: "user_not_found", msg: "User not found" });
      const hashed = crypto.randomBytes(16).toString("hex");
      recoveryTokens.set(hashed, { email, used: false });
      adminCalls.push({ op: "generate_link", email });
      return send(200, {
        id: user.id, email, action_link: `http://supabase.invalid/verify?token=${hashed}`,
        email_otp: "123456", hashed_token: hashed, verification_type: body.type, redirect_to: "",
      });
    }
    const adminUser = path.match(/^\/auth\/v1\/admin\/users(?:\/([0-9a-f-]+))?$/);
    if (adminUser) {
      if (request.method === "POST") {
        const email = String(body.email);
        if (await userByEmail(email)) return send(422, { code: 422, error_code: "email_exists", msg: "A user with this email address has already been registered" });
        const id = crypto.randomUUID();
        await db.query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
        adminCalls.push({ op: "create_user", email, hasPassword: body.password !== undefined });
        return send(200, { id, email, aud: "authenticated" });
      }
      if (request.method === "DELETE") {
        await db.query("delete from auth.users where id = $1", [adminUser[1]]);
        adminCalls.push({ op: "delete_user" });
        return send(200, {});
      }
      adminCalls.push({ op: "update_user" });
      return send(200, { id: adminUser[1] });
    }

    // ---- fake Supabase Storage (product photos) ----
    if (path.startsWith("/storage/v1/object/public/")) {
      response.writeHead(200, { "content-type": "image/png" });
      return response.end(PNG);
    }
    if (path.startsWith("/storage/v1/object/")) {
      adminCalls.push({ op: `storage_${request.method?.toLowerCase()}` });
      return send(200, request.method === "DELETE" ? [] : { Key: path });
    }

    response.writeHead(404);
    response.end();
  } catch (error) {
    console.error("fake services error:", path, error);
    send(500, { error: String(error) });
  }
});

async function main() {
  postgres = await startPostgres(DB_PORT);
  await (await createDatabase(postgres, "plathong_e2e")).end();
  const pool = new Pool({ connectionString: postgres.url("plathong_e2e"), max: 4 });
  // On shutdown PostgreSQL closes the connections; that is not an error worth printing.
  pool.on("error", () => undefined);
  db = dbFromPool(pool);
  await applyMigrations(db);
  await resetAndSeed(db);
  smtp.listen(SMTP_PORT, "127.0.0.1");
  server.listen(CONTROL_PORT, "127.0.0.1", () => console.log("test services ready"));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void (postgres ? postgres.stop() : Promise.resolve()).finally(() => process.exit(0));
  });
}
