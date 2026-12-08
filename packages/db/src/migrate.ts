import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { createDb } from "./client";

export const MIGRATIONS_FOLDER = fileURLToPath(new URL("../migrations", import.meta.url));

/** pg_advisory_lock key shared by every process that runs migrations (spec M7b §1.4). */
export const MIGRATION_LOCK_KEY = 720_261_208;

export async function runMigrations(
  url: string,
  folder: string = MIGRATIONS_FOLDER,
): Promise<void> {
  // Session-level lock on its own connection: web and worker pre-deploys may start together.
  const lock = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    await lock`select pg_advisory_lock(${MIGRATION_LOCK_KEY}::bigint)`;
    const { db, close } = createDb(url, { max: 1 });
    try {
      await migrate(db, { migrationsFolder: folder });
    } finally {
      await close();
    }
  } finally {
    await lock`select pg_advisory_unlock(${MIGRATION_LOCK_KEY}::bigint)`.catch(() => undefined);
    await lock.end();
  }
}

const SAFE_DATABASE_NAME = /^[a-z_][a-z0-9_]*$/;

/**
 * Creates the database named in `url` when it does not exist, through the server's `postgres`
 * database. Returns true when it was created. Never prints the URL (it holds a password).
 */
export async function ensureDatabase(url: string): Promise<boolean> {
  const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
  if (!SAFE_DATABASE_NAME.test(name)) throw new Error("ensureDatabase: unsupported database name");
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const sql = postgres(admin.toString(), { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql`select 1 from pg_database where datname = ${name}`;
    if (rows.length > 0) return false;
    // The name matched SAFE_DATABASE_NAME, so quoting it is enough.
    await sql.unsafe(`create database "${name}"`);
    return true;
  } finally {
    await sql.end();
  }
}
