import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function findServerRoot(startDir: string = __dirname): string {
  let current = path.resolve(startDir);
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(path.join(current, "package.json"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return path.resolve(__dirname, "..");
}

export const serverRoot = findServerRoot(__dirname);
const repoRoot = path.resolve(serverRoot, "../..");

dotenv.config({ path: path.resolve(repoRoot, ".env") });
dotenv.config({ path: path.resolve(serverRoot, ".env") });

const rawEnvSchema = z.object({
  NODE_ENV: z.string().trim().min(1).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).optional(),
  LEARNING_CENTER_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  LEARNING_CENTER_MODE: z.string().optional(),
  DATA_DIR: z.string().trim().min(1).optional(),
  LEARNING_CENTER_DATA_DIR: z.string().trim().min(1).optional(),
  DATABASE_URL: z.string().trim().min(1).optional(),
  WEB_DIST_DIR: z.string().trim().optional(),
  APP_URL: z.string().trim().url().optional(),
  BETTER_AUTH_URL: z.string().trim().url().optional(),
  TRUSTED_ORIGINS: z.string().optional().default(""),
  BETTER_AUTH_SECRET: z.string().optional(),
  OWNER_NAME: z.string().trim().min(1).optional(),
  OWNER_EMAIL: z.string().trim().email().optional(),
  OWNER_PASSWORD: z.string().optional(),
  LEARNING_CENTER_USERNAME: z.string().trim().optional(),
  LEARNING_CENTER_PASSWORD: z.string().optional(),
  GIT_SHA: z.string().optional().default("local"),
  BUILD_TIME: z.string().optional().default(""),
});

const parsed = rawEnvSchema.safeParse(process.env);
if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
    .join("; ");
  throw new Error(`[env] Invalid environment configuration: ${details}`);
}

const raw = parsed.data;
const isProduction = raw.NODE_ENV === "production";

function resolvePathFromRepo(rawDir: string): string {
  return path.isAbsolute(rawDir) ? rawDir : path.resolve(repoRoot, rawDir);
}

const dataDir = resolvePathFromRepo(raw.DATA_DIR || raw.LEARNING_CENTER_DATA_DIR || "./data");

function loadOrCreatePersistentAuthSecret(): string {
  const secretFile = path.join(dataDir, ".better-auth-secret");
  try {
    if (existsSync(secretFile)) {
      const existing = readFileSync(secretFile, "utf8").trim();
      if (existing.length >= 32) return existing;
    }
    // Reuse v1 sessionSecret if available
    const legacyAuthFile = path.join(dataDir, "auth.json");
    let candidate = "";
    if (existsSync(legacyAuthFile)) {
      try {
        const legacy = JSON.parse(readFileSync(legacyAuthFile, "utf8")) as {
          sessionSecret?: string;
        };
        if (typeof legacy.sessionSecret === "string" && legacy.sessionSecret.length >= 32) {
          candidate = legacy.sessionSecret;
        }
      } catch {
        // ignore invalid legacy auth.json
      }
    }
    if (!candidate) {
      candidate = randomBytes(32).toString("base64url");
    }
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    writeFileSync(secretFile, `${candidate}\n`, { mode: 0o600 });
    return candidate;
  } catch {
    return "dev-only-secret-change-in-production-32chars";
  }
}

const betterAuthSecret =
  raw.BETTER_AUTH_SECRET && raw.BETTER_AUTH_SECRET.trim().length >= 32
    ? raw.BETTER_AUTH_SECRET.trim()
    : loadOrCreatePersistentAuthSecret();

const legacyUser = raw.LEARNING_CENTER_USERNAME?.trim();
const ownerEmail =
  raw.OWNER_EMAIL ??
  (legacyUser
    ? legacyUser.includes("@")
      ? legacyUser
      : `${legacyUser}@local.learning`
    : "admin@local.learning");
const ownerName = raw.OWNER_NAME ?? legacyUser ?? "Owner";
const ownerPassword =
  raw.OWNER_PASSWORD ?? raw.LEARNING_CENTER_PASSWORD ?? "change-me-strong-password";

const port = raw.PORT ?? raw.LEARNING_CENTER_PORT ?? (isProduction ? 4174 : 3001);
const defaultProdUrl = "https://learning-center.island-x.autos";
const appUrl =
  raw.APP_URL ?? (isProduction && raw.LEARNING_CENTER_MODE === "remote" ? defaultProdUrl : "http://localhost:5173");
const betterAuthUrl =
  raw.BETTER_AUTH_URL ??
  (isProduction && raw.LEARNING_CENTER_MODE === "remote" ? appUrl : `http://localhost:${port}`);

function resolveDatabaseUrl(rawUrl?: string): string {
  if (!rawUrl) {
    return `file:${path.join(dataDir, "learning-center-v2.db")}`;
  }
  if (!rawUrl.startsWith("file:")) {
    return rawUrl;
  }
  const filePath = rawUrl.slice("file:".length);
  if (path.isAbsolute(filePath)) {
    return rawUrl;
  }
  return `file:${path.resolve(serverRoot, filePath)}`;
}

const trustedOriginsEnv = raw.TRUSTED_ORIGINS.split(",")
  .map((item) => item.trim())
  .filter(Boolean);

export const env = {
  NODE_ENV: raw.NODE_ENV,
  IS_PRODUCTION: isProduction,
  PORT: port,
  DATA_DIR: dataDir,
  DATABASE_URL: resolveDatabaseUrl(raw.DATABASE_URL),
  WEB_DIST_DIR: raw.WEB_DIST_DIR ? resolvePathFromRepo(raw.WEB_DIST_DIR) : "",
  APP_URL: appUrl,
  BETTER_AUTH_URL: betterAuthUrl,
  TRUSTED_ORIGINS: trustedOriginsEnv,
  BETTER_AUTH_SECRET: betterAuthSecret,
  OWNER_NAME: ownerName,
  OWNER_EMAIL: ownerEmail,
  OWNER_PASSWORD: ownerPassword,
  GIT_SHA: raw.GIT_SHA,
  BUILD_TIME: raw.BUILD_TIME || new Date().toISOString(),
  IS_HTTPS: appUrl.startsWith("https://") || betterAuthUrl.startsWith("https://"),
  MAX_BOOK_BYTES: 2 * 1024 * 1024 * 1024,
  MAX_INDEX_BYTES: 256 * 1024 * 1024,
  MAX_AI_JOB_REQUEST_BYTES: 512 * 1024,
} as const;
