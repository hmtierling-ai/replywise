import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { createDb } from "./client";

export const MIGRATIONS_FOLDER = fileURLToPath(new URL("../migrations", import.meta.url));

export async function runMigrations(
  url: string,
  folder: string = MIGRATIONS_FOLDER,
): Promise<void> {
  const { db, close } = createDb(url, { max: 1 });
  try {
    await migrate(db, { migrationsFolder: folder });
  } finally {
    await close();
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
