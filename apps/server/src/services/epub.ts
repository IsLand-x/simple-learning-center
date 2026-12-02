import { randomUUID } from "node:crypto";
import { rm, stat } from "node:fs/promises";
import { posix } from "node:path";
import type { Readable } from "node:stream";
import type { BookItem, TocItem } from "@learning-center/shared";
import { DOMParser } from "@xmldom/xmldom";
import yauzl from "yauzl";
import { prisma } from "../db.js";
import { env } from "../env.js";
import { statusError } from "../lib/errors.js";
import { bookPath, saveCoverFromDataUrl, writeStreamToFile } from "../lib/files.js";

interface XmlElement extends Element {
  getAttribute(name: string): string;
  readonly textContent: string;
}

const XML_LIMIT = 4 * 1024 * 1024;

function parseXml(data: Buffer) {
  const xml = data.toString("utf8");
  if (/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(xml)) throw new Error("不支持 XML 实体声明");
  return new DOMParser({
    errorHandler: {
      warning() {},
      error() {
        throw new Error("XML 格式错误");
      },
      fatalError() {
        throw new Error("XML 格式错误");
      },
    },
  }).parseFromString(xml, "application/xml");
}

const elements = (node: Document | XmlElement, name: string) =>
  Array.from(node.getElementsByTagNameNS("*", name)) as XmlElement[];

export async function readEpubMetadata(filePath: string): Promise<{
  title?: string;
  author?: string;
  coverDataUrl?: string;
  toc: TocItem[];
}> {
  let zip: yauzl.ZipFile | undefined;
  try {
    zip = await new Promise<yauzl.ZipFile>((resolve, reject) =>
      yauzl.open(filePath, { lazyEntries: true, autoClose: false }, (error, value) =>
        error ? reject(error) : resolve(value!),
      ),
    );
    const entries = new Map<string, yauzl.Entry>();
    await new Promise<void>((resolve, reject) => {
      zip!.on("error", reject);
      zip!.on("end", resolve);
      zip!.on("entry", (entry: yauzl.Entry) => {
        if (entries.size >= 20000 || entries.has(entry.fileName)) {
          return reject(new Error("EPUB 条目过多或重复"));
        }
        entries.set(entry.fileName, entry);
        zip!.readEntry();
      });
      zip!.readEntry();
    });

    async function read(name: string, limit = XML_LIMIT): Promise<Buffer> {
      const entry = entries.get(name);
      if (!entry || entry.uncompressedSize > limit) throw new Error("EPUB 条目缺失或过大");
      const stream = await new Promise<Readable>((resolve, reject) =>
        zip!.openReadStream(entry, (error, value) => (error ? reject(error) : resolve(value!))),
      );
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of stream) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
        size += buf.length;
        if (size > limit) {
          stream.destroy();
          throw new Error("EPUB 条目过大");
        }
        chunks.push(buf);
      }
      return Buffer.concat(chunks);
    }

    if ((await read("mimetype", 100)).toString().trim() !== "application/epub+zip") {
      throw new Error("不是 EPUB");
    }

    const container = parseXml(await read("META-INF/container.xml"));
    const root = elements(container, "rootfile")[0]?.getAttribute("full-path") as string;
    const opf = parseXml(await read(root));
    if (!elements(opf, "spine").length || !elements(opf, "manifest").length) {
      throw new Error("EPUB 缺少阅读结构");
    }

    const items = elements(opf, "item");
    const resolveHref = (href: string) =>
      posix.normalize(posix.join(posix.dirname(root), decodeURIComponent(href)));
    const spineItems = elements(opf, "itemref");
    if (
      !spineItems.length ||
      spineItems.some((ref) => {
        const item = items.find((entry) => entry.getAttribute("id") === ref.getAttribute("idref"));
        return !item || !entries.has(resolveHref(item.getAttribute("href")));
      })
    ) {
      throw new Error("EPUB 缺少章节文件");
    }

    const coverId = elements(opf, "meta")
      .find((item) => item.getAttribute("name") === "cover")
      ?.getAttribute("content");
    const cover = items.find(
      (item) =>
        item.getAttribute("properties").split(/\s+/).includes("cover-image") ||
        (coverId && item.getAttribute("id") === coverId),
    );
    let coverDataUrl: string | undefined;
    if (cover && /^image\/(png|jpeg|gif|webp|avif)$/.test(cover.getAttribute("media-type"))) {
      const data = await read(resolveHref(cover.getAttribute("href")), 8 * 1024 * 1024);
      coverDataUrl = `data:${cover.getAttribute("media-type")};base64,${data.toString("base64")}`;
    }

    let toc: TocItem[] = [];
    const children = (node: XmlElement | undefined, name: string): XmlElement[] =>
      Array.from(node?.childNodes || []).filter(
        (child): child is XmlElement =>
          child.nodeType === 1 && (child as Element).localName === name,
      );
    const hrefFrom = (file: string, href: string) => {
      const resolved = new URL(href, `https://epub.invalid/${file}`);
      if (resolved.origin !== "https://epub.invalid") throw new Error("目录地址无效");
      return resolved.pathname.slice(1) + resolved.hash;
    };

    const nav = items.find((item) => item.getAttribute("properties").split(/\s+/).includes("nav"));
    if (nav) {
      const navPath = resolveHref(nav.getAttribute("href"));
      const doc = parseXml(await read(navPath));
      const tocNav = elements(doc, "nav").find((item) =>
        (item.getAttribute("epub:type") || item.getAttribute("type")).split(/\s+/).includes("toc"),
      );
      const mapList = (list: XmlElement | undefined): TocItem[] =>
        children(list, "li").map((li, index) => {
          const anchor = children(li, "a")[0];
          const label = anchor || children(li, "span")[0];
          const sub = mapList(children(li, "ol")[0]);
          return {
            id: li.getAttribute("id") || `toc-${index}-${anchor?.getAttribute("href") || ""}`,
            href: anchor ? hrefFrom(navPath, anchor.getAttribute("href")) : "",
            label: label?.textContent.trim() || "未命名章节",
            ...(sub.length ? { subitems: sub } : {}),
          };
        });
      if (tocNav) toc = mapList(children(tocNav, "ol")[0]);
    }

    if (!toc.length) {
      const ncx =
        items.find(
          (item) => item.getAttribute("id") === elements(opf, "spine")[0]?.getAttribute("toc"),
        ) || items.find((item) => item.getAttribute("media-type") === "application/x-dtbncx+xml");
      if (ncx) {
        const ncxPath = resolveHref(ncx.getAttribute("href"));
        const doc = parseXml(await read(ncxPath));
        const mapPoints = (parent: XmlElement | undefined): TocItem[] =>
          children(parent, "navPoint").map((point, index) => {
            const href = children(point, "content")[0]?.getAttribute("src");
            const sub = mapPoints(point);
            return {
              id: point.getAttribute("id") || `toc-${index}`,
              href: href ? hrefFrom(ncxPath, href) : "",
              label: elements(point, "text")[0]?.textContent.trim() || "未命名章节",
              ...(sub.length ? { subitems: sub } : {}),
            };
          });
        toc = mapPoints(elements(doc, "navMap")[0]);
      }
    }

    return {
      title: elements(opf, "title")[0]?.textContent.trim(),
      author: elements(opf, "creator")[0]?.textContent.trim(),
      coverDataUrl,
      toc,
    };
  } catch {
    throw statusError(400, "EPUB 文件无效、损坏或元数据超过限制");
  } finally {
    zip?.close();
  }
}

export const BOOK_LIST_SELECT = {
  id: true,
  kind: true,
  title: true,
  author: true,
  fileName: true,
  fileSize: true,
  createdAt: true,
  updatedAt: true,
  pinnedAt: true,
  archivedAt: true,
  progress: true,
  currentCfi: true,
  currentChapter: true,
  currentPage: true,
  totalPages: true,
  locationUpdatedAt: true,
  deletedAt: true,
} as const;

export function serializeBookRow(row: {
  id: string;
  kind: string;
  title: string;
  author: string;
  fileName: string;
  fileSize: number;
  coverDataUrl?: string | null;
  createdAt: number;
  updatedAt: number;
  pinnedAt: number | null;
  archivedAt: number | null;
  progress: number;
  currentCfi: string | null;
  currentChapter: string;
  currentPage: number | null;
  totalPages: number | null;
  locationUpdatedAt: number | null;
  tocJson?: string | null;
  deletedAt: number | null;
}): BookItem {
  let toc: TocItem[] = [];
  if (row.tocJson) {
    try {
      const parsed = JSON.parse(row.tocJson);
      if (Array.isArray(parsed)) toc = parsed as TocItem[];
    } catch {
      toc = [];
    }
  }
  return {
    id: row.id,
    kind: row.kind === "demo" ? "demo" : "epub",
    title: row.title,
    author: row.author,
    fileName: row.fileName,
    fileSize: row.fileSize,
    coverUrl: row.kind === "epub" ? `/api/books/${encodeURIComponent(row.id)}/cover` : null,
    coverDataUrl: row.coverDataUrl ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    pinnedAt: row.pinnedAt,
    archivedAt: row.archivedAt,
    progress: row.progress,
    currentCfi: row.currentCfi,
    currentChapter: row.currentChapter,
    currentPage: row.currentPage,
    totalPages: row.totalPages,
    locationUpdatedAt: row.locationUpdatedAt,
    toc,
    deletedAt: row.deletedAt,
  };
}

export async function importEpubFromStream(
  ownerId: string,
  readable: NodeJS.ReadableStream,
  fileName: string,
): Promise<BookItem> {
  const id = randomUUID();
  const targetPath = bookPath(id);
  try {
    await writeStreamToFile(readable, targetPath, env.MAX_BOOK_BYTES);
    const [fileStat, metadata] = await Promise.all([
      stat(targetPath),
      readEpubMetadata(targetPath),
    ]);

    if (metadata.coverDataUrl) {
      await saveCoverFromDataUrl(id, metadata.coverDataUrl);
    }

    const now = Date.now();
    const title = metadata.title || fileName.replace(/\.epub$/i, "") || "未命名书籍";
    const author = metadata.author || "未知作者";
    const firstChapter = metadata.toc[0]?.label || "开始阅读";

    const created = await prisma.book.create({
      data: {
        id,
        ownerId,
        kind: "epub",
        title,
        author,
        fileName,
        fileSize: fileStat.size,
        coverDataUrl: null,
        createdAt: now,
        updatedAt: now,
        progress: 0,
        currentChapter: firstChapter,
        currentPage: 1,
        tocJson: JSON.stringify(metadata.toc),
      },
    });

    return serializeBookRow(created);
  } catch (error) {
    await rm(targetPath, { force: true });
    throw error;
  }
}
