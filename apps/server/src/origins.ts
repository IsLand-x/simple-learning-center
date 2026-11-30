import { env } from "./env.js";

function normalizeOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed).origin;
  } catch {
    return null;
  }
}

function isLocalOrLanHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "::1" ||
    lower === "[::1]" ||
    lower.endsWith(".local")
  ) {
    return true;
  }

  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (!ipv4) return false;
  const a = Number(ipv4[1]);
  const b = Number(ipv4[2]);
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

const staticAllowedOrigins = new Set<string>(
  [
    env.APP_URL,
    env.BETTER_AUTH_URL,
    ...env.TRUSTED_ORIGINS,
    ...(!env.IS_PRODUCTION
      ? ["http://localhost:5173", "http://127.0.0.1:5173", "https://localhost"]
      : []),
  ]
    .map(normalizeOrigin)
    .filter((v): v is string => Boolean(v)),
);

export function isAllowedOrigin(origin: string | null | undefined): boolean {
  if (!origin) return false;
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;

  if (staticAllowedOrigins.has(normalized)) {
    return true;
  }

  if (env.IS_PRODUCTION) {
    return false;
  }

  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    if (isLocalOrLanHost(parsed.hostname)) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

export function resolveTrustedOrigins(request?: Request): string[] {
  const origins = new Set<string>(staticAllowedOrigins);

  const reqOrigin = request?.headers.get("origin");
  if (reqOrigin && isAllowedOrigin(reqOrigin)) {
    const normalized = normalizeOrigin(reqOrigin);
    if (normalized) origins.add(normalized);
  }

  const forwardedHost =
    request?.headers.get("x-forwarded-host") ?? request?.headers.get("host");
  const forwardedProto =
    request?.headers.get("x-forwarded-proto") ?? (env.IS_HTTPS ? "https" : "http");
  if (forwardedHost) {
    const hostOrigin = normalizeOrigin(`${forwardedProto}://${forwardedHost}`);
    if (hostOrigin && isAllowedOrigin(hostOrigin)) {
      origins.add(hostOrigin);
    }
  }

  return Array.from(origins);
}
