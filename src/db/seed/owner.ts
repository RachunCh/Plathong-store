import { createClient } from "@supabase/supabase-js";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { auditLogs, roles, userProfiles } from "../schema";

function requireEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set (check .env.local)`);
  return value;
}

function ask(question: string, hidden = false): Promise<string> {
  return new Promise((resolve, reject) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    let input = "";

    if (!hidden) {
      stdin.setEncoding("utf8");
      stdin.once("data", (chunk) => {
        stdin.pause();
        resolve(String(chunk).trim());
      });
      stdin.resume();
      return;
    }

    if (!stdin.isTTY) {
      reject(new Error("A terminal is required to enter the password."));
      return;
    }
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (char: string) => {
      for (const key of char) {
        if (key === "\u0003") {
          stdin.setRawMode(false);
          process.exit(1);
        } else if (key === "\r" || key === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.removeListener("data", onData);
          process.stdout.write("\n");
          resolve(input);
          return;
        } else if (key === "\u007f") {
          input = input.slice(0, -1);
        } else {
          input += key;
        }
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const sql = postgres(requireEnv("DATABASE_URL"), { max: 1, prepare: false });
  const db = drizzle(sql);
  const supabase = createClient(
    requireEnv("SUPABASE_URL"),
    requireEnv("SUPABASE_SECRET_KEY"),
    { auth: { autoRefreshToken: false, persistSession: false } },
  );

  try {
    const [ownerRole] = await db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.code, "owner"));
    if (!ownerRole) {
      throw new Error("Owner role not found. Run `npm run db:seed` first.");
    }

    const [existingOwner] = await db
      .select({ id: userProfiles.id })
      .from(userProfiles)
      .where(eq(userProfiles.roleId, ownerRole.id))
      .limit(1);
    if (existingOwner) {
      throw new Error("An Owner already exists. Manage users from the app.");
    }

    const email = (await ask("Owner email: ")).toLowerCase();
    const displayName = await ask("Display name: ");
    const password = await ask("Password (min 12 characters): ", true);
    const confirm = await ask("Confirm password: ", true);

    if (!email.includes("@") || !displayName) {
      throw new Error("A valid email and display name are required.");
    }
    if (password.length < 12) {
      throw new Error("Password must be at least 12 characters.");
    }
    if (password !== confirm) throw new Error("Passwords do not match.");

    const { data, error } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (error || !data.user) {
      throw new Error(`Could not create the auth user: ${error?.message}`);
    }

    try {
      await db.transaction(async (tx) => {
        await tx.insert(userProfiles).values({
          id: data.user.id,
          displayName,
          roleId: ownerRole.id,
          preferredLanguage: "th",
        });
        await tx.insert(auditLogs).values({
          actorId: data.user.id,
          action: "user.create_owner",
          entityType: "user",
          entityId: data.user.id,
          afterData: { email, role: "owner" },
        });
      });
    } catch (profileError) {
      // Do not leave an auth account that has no profile.
      await supabase.auth.admin.deleteUser(data.user.id);
      throw profileError;
    }

    console.log(`Owner created: ${email}`);
  } finally {
    await sql.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
