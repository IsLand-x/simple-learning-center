import { randomUUID } from "node:crypto";
import { DEFAULT_AI_PREFERENCES, DEFAULT_READER_PREFERENCES } from "@learning-center/shared";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { hashPassword } from "better-auth/crypto";
import { prisma } from "./db.js";
import { env } from "./env.js";
import { resolveTrustedOrigins } from "./origins.js";

const prismaProvider =
  env.DATABASE_URL.startsWith("postgres://") || env.DATABASE_URL.startsWith("postgresql://")
    ? "postgresql"
    : "sqlite";

export const auth = betterAuth({
  appName: "Learning Center",
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: prismaAdapter(prisma, {
    provider: prismaProvider,
  }),
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 8,
  },
  trustedOrigins: (request) => resolveTrustedOrigins(request),
  advanced: {
    useSecureCookies: env.IS_HTTPS,
  },
});

export type AuthSession = typeof auth.$Infer.Session;
export type AuthUser = AuthSession["user"];

/**
 * Bootstraps the single self-hosted owner account on first startup using
 * OWNER_EMAIL / OWNER_PASSWORD environment variables (public sign-up is disabled).
 * Returns the owner user ID.
 */
export async function bootstrapOwner(): Promise<string> {
  const existing = await prisma.user.findFirst({ select: { id: true } });
  if (existing) {
    return existing.id;
  }

  const email = env.OWNER_EMAIL.trim().toLowerCase();
  const passwordHash = await hashPassword(env.OWNER_PASSWORD);
  const userId = randomUUID();
  const accountId = randomUUID();
  const now = Date.now();

  await prisma.$transaction(async (tx) => {
    await tx.user.create({
      data: {
        id: userId,
        name: env.OWNER_NAME,
        email,
        emailVerified: true,
      },
    });

    await tx.account.create({
      data: {
        id: accountId,
        accountId: userId,
        providerId: "credential",
        userId,
        password: passwordHash,
      },
    });

    await tx.userPreference.create({
      data: {
        ownerId: userId,
        themeMode: "system",
        readerPreferencesJson: JSON.stringify(DEFAULT_READER_PREFERENCES),
        aiPreferencesJson: JSON.stringify(DEFAULT_AI_PREFERENCES),
        updatedAt: now,
      },
    });
  });

  console.log(`[auth] Bootstrapped single-owner account: ${email}`);
  return userId;
}
