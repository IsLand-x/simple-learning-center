import { mkdirSync } from "node:fs";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../generated/client.js";
import { env } from "./env.js";

if (env.DATABASE_URL.startsWith("file:")) {
  const dbPath = env.DATABASE_URL.slice("file:".length);
  mkdirSync(path.dirname(dbPath), { recursive: true, mode: 0o700 });
}

const adapter = new PrismaBetterSqlite3({
  url: env.DATABASE_URL,
});

export const prisma = new PrismaClient({ adapter });

export async function initDatabase(): Promise<void> {
  if (!env.DATABASE_URL.startsWith("file:")) {
    return;
  }
  try {
    await prisma.$queryRawUnsafe("PRAGMA journal_mode = WAL;");
    await prisma.$queryRawUnsafe("PRAGMA busy_timeout = 5000;");
    await prisma.$queryRawUnsafe("PRAGMA foreign_keys = ON;");
  } catch (err) {
    console.warn("[db] Failed to configure SQLite PRAGMAs:", err);
  }
}
