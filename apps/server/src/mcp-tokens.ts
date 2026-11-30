import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { McpTokenCreated, McpTokenItem } from "@learning-center/shared";
import { prisma } from "./db.js";

function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

function toTokenItem(row: {
  id: string;
  name: string;
  tokenPrefix: string;
  lastUsedAt: number | null;
  createdAt: number;
}): McpTokenItem {
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    lastUsedAt: row.lastUsedAt ? new Date(row.lastUsedAt).toISOString() : null,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

export async function listMcpTokens(ownerId: string): Promise<McpTokenItem[]> {
  const rows = await prisma.mcpToken.findMany({
    where: { ownerId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      tokenPrefix: true,
      lastUsedAt: true,
      createdAt: true,
    },
  });
  return rows.map(toTokenItem);
}

export async function createMcpToken(ownerId: string, name: string): Promise<McpTokenCreated> {
  const id = randomUUID();
  const secret = `lc_mcp_${randomBytes(24).toString("base64url")}`;
  const tokenPrefix = `${secret.slice(0, 14)}…${secret.slice(-4)}`;
  const tokenHash = hashToken(secret);
  const now = Date.now();
  const cleanName = name.trim().slice(0, 60) || "OpenAPI / MCP Token";

  await prisma.mcpToken.create({
    data: {
      id,
      ownerId,
      name: cleanName,
      tokenPrefix,
      tokenHash,
      lastUsedAt: null,
      createdAt: now,
    },
  });

  return {
    token: {
      id,
      name: cleanName,
      tokenPrefix,
      lastUsedAt: null,
      createdAt: new Date(now).toISOString(),
    },
    secret,
  };
}

export async function revokeMcpToken(ownerId: string, tokenId: string): Promise<boolean> {
  const result = await prisma.mcpToken.deleteMany({
    where: { id: tokenId, ownerId },
  });
  return result.count > 0;
}

export async function verifyMcpToken(
  rawToken: string,
): Promise<{ ownerId: string; tokenId: string } | null> {
  const trimmed = rawToken.trim();
  if (!trimmed) return null;

  const tokenHash = hashToken(trimmed);
  const row = await prisma.mcpToken.findUnique({
    where: { tokenHash },
    select: { id: true, ownerId: true },
  });
  if (!row) return null;

  await prisma.mcpToken.update({
    where: { id: row.id },
    data: { lastUsedAt: Date.now() },
  });
  return { ownerId: row.ownerId, tokenId: row.id };
}
