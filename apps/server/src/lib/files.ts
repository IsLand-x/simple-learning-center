import { createReadStream, createWriteStream } from "node:fs";
import { access, mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { env } from "../env.js";
import { errorHasCode, statusError } from "./errors.js";

export const BOOK_DIRECTORY = join(env.DATA_DIR, "books");
export const COVER_DIRECTORY = join(env.DATA_DIR, "covers");
export const SEARCH_INDEX_DIRECTORY = join(env.DATA_DIR, "search-indexes");
export const KNOWLEDGE_MAP_DIRECTORY = join(env.DATA_DIR, "knowledge-maps");
export const BACKUP_DIRECTORY = join(env.DATA_DIR, "backups");

function encodedId(value: unknown): string {
  if (typeof value !== "string" || !value || value.length > 200 || value.includes("\0")) {
    throw statusError(400, "资源标识不正确");
  }
  return encodeURIComponent(value).replaceAll(".", "%2E");
}

export function bookPath(bookId: string) {
  return join(BOOK_DIRECTORY, `${encodedId(bookId)}.epub`);
}

export function coverDirectoryPath(bookId: string) {
  return join(COVER_DIRECTORY, encodedId(bookId));
}

export function searchIndexPath(bookId: string) {
  return join(SEARCH_INDEX_DIRECTORY, `${encodedId(bookId)}.json`);
}

export function knowledgeMapDirectoryPath(bookId: string) {
  return join(KNOWLEDGE_MAP_DIRECTORY, encodedId(bookId));
}

export async function exists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export async function initializeDataDirectories(): Promise<void> {
  await Promise.all([
    mkdir(BOOK_DIRECTORY, { recursive: true, mode: 0o700 }),
    mkdir(COVER_DIRECTORY, { recursive: true, mode: 0o700 }),
    mkdir(SEARCH_INDEX_DIRECTORY, { recursive: true, mode: 0o700 }),
    mkdir(KNOWLEDGE_MAP_DIRECTORY, { recursive: true, mode: 0o700 }),
  ]);
}

export async function findBookCoverPath(bookId: string): Promise<string | null> {
  const directory = coverDirectoryPath(bookId);
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    const entry = entries.find(
      (candidate) =>
        candidate.isFile() && /^cover\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(candidate.name),
    );
    return entry ? join(directory, entry.name) : null;
  } catch (error) {
    if (errorHasCode(error, "ENOENT")) return null;
    throw error;
  }
}

export async function saveCoverFromDataUrl(bookId: string, dataUrl?: string | null): Promise<void> {
  if (!dataUrl) return;
  const match = /^data:image\/(png|jpeg|jpg|gif|webp|avif);base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl);
  if (!match) return;
  const rawExt = match[1]!.toLowerCase();
  const ext = rawExt === "jpeg" ? "jpg" : rawExt;
  const bytes = Buffer.from(match[2]!, "base64");
  if (!bytes.length || bytes.length > 8 * 1024 * 1024) return;
  const dir = coverDirectoryPath(bookId);
  await rm(dir, { recursive: true, force: true });
  await atomicWrite(join(dir, `cover.${ext}`), bytes);
}

export async function deleteBookArtifacts(bookId: string): Promise<void> {
  await Promise.all([
    rm(bookPath(bookId), { force: true }),
    rm(coverDirectoryPath(bookId), { recursive: true, force: true }),
    rm(searchIndexPath(bookId), { force: true }),
    rm(knowledgeMapDirectoryPath(bookId), { recursive: true, force: true }),
  ]);
}

export async function atomicWrite(targetPath: string, data: string | Buffer | Uint8Array) {
  await mkdir(dirname(targetPath), { recursive: true, mode: 0o700 });
  const temporaryPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  try {
    await writeFile(temporaryPath, data, { mode: 0o600 });
    await rename(temporaryPath, targetPath);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw error;
  }
}

export async function writeStreamToFile(
  readable: Readable | NodeJS.ReadableStream,
  targetPath: string,
  maxBytes: number,
): Promise<number> {
  await mkdir(dirname(targetPath), { recursive: true, mode: 0o700 });
  const temporaryPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  let size = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      size += chunk.length;
      const error = size > maxBytes ? statusError(413, "上传文件过大") : null;
      callback(error, chunk);
    },
  });
  try {
    await pipeline(readable, limiter, createWriteStream(temporaryPath, { mode: 0o600 }));
    if (!size) throw statusError(400, "上传文件为空");
    await rename(temporaryPath, targetPath);
    return size;
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw error;
  }
}

const MIME_BY_EXT: Record<string, string> = {
  ".epub": "application/epub+zip",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".js": "text/plain; charset=utf-8",
};

export async function buildFileResponse(
  targetPath: string,
  method: string,
  options?: { cacheControl?: string; etag?: string; ifNoneMatch?: string | null },
): Promise<Response | null> {
  let fileStat;
  try {
    fileStat = await stat(targetPath);
  } catch (error) {
    if (errorHasCode(error, "ENOENT")) return null;
    throw error;
  }
  if (!fileStat.isFile()) return null;

  const etag = options?.etag ?? `W/"${fileStat.size}-${Math.trunc(fileStat.mtimeMs)}"`;
  const headers = new Headers();
  headers.set("Content-Type", MIME_BY_EXT[extname(targetPath).toLowerCase()] ?? "application/octet-stream");
  headers.set("ETag", etag);
  if (options?.cacheControl) {
    headers.set("Cache-Control", options.cacheControl);
  }

  if (options?.ifNoneMatch) {
    const cleanEtag = etag.replace(/^W\//, "");
    const matched = options.ifNoneMatch
      .split(",")
      .some((part) => {
        const trimmed = part.trim();
        return trimmed === "*" || trimmed.replace(/^W\//, "") === cleanEtag;
      });
    if (matched) {
      return new Response(null, { status: 304, headers });
    }
  }

  headers.set("Content-Length", String(fileStat.size));
  const body = method === "HEAD" ? null : (Readable.toWeb(createReadStream(targetPath)) as ReadableStream<Uint8Array>);
  return new Response(body, { status: 200, headers });
}
