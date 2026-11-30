import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "./env.js";

function deriveKey(namespace: string): Buffer {
  return createHash("sha256")
    .update(`${namespace}:${env.BETTER_AUTH_SECRET}`, "utf8")
    .digest();
}

export function encryptSecret(plainText: string, namespace: string): string {
  if (!plainText) return "";
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(namespace), iv);
  const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}.${tag.toString("base64")}.${encrypted.toString("base64")}`;
}

export function decryptSecret(
  encoded: string | null | undefined,
  namespace: string,
): string {
  if (!encoded) return "";
  const parts = encoded.split(".");
  if (parts.length !== 3) return "";
  try {
    const iv = Buffer.from(parts[0]!, "base64");
    const tag = Buffer.from(parts[1]!, "base64");
    const encrypted = Buffer.from(parts[2]!, "base64");
    const decipher = createDecipheriv("aes-256-gcm", deriveKey(namespace), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

export function maskSecret(secret: string): string | null {
  if (!secret) return null;
  if (secret.length <= 4) return "••••";
  return `••••••••${secret.slice(-4)}`;
}
