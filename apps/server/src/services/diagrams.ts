import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { DOMParser } from "@xmldom/xmldom";
import { getQuickJS } from "quickjs-emscripten";
import { prisma } from "../db.js";
import { atomicWrite, knowledgeMapDirectoryPath } from "../lib/files.js";

export const DIAGRAM_GUIDANCE = `当你用图示、流程图、架构图、对比图、坐标曲线或示意图解释书中概念时，可以调用 render_diagram 工具。
编写自包含的纯 JavaScript 代码并 return 完整 <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 720"> 字符串，禁用 <script>、外部图片或 foreignObject。使用简洁配色、清晰中文标签和合理留白。`;

export async function executeSvgScript(script: string): Promise<string> {
  if (!script.trim() || script.length > 40_000) {
    throw new Error("绘图脚本须为 1—40000 字符。");
  }
  const quickJS = await getQuickJS();
  const runtime = quickJS.newRuntime();
  runtime.setMemoryLimit(32 * 1024 * 1024);
  runtime.setMaxStackSize(512 * 1024);
  const deadline = Date.now() + 1500;
  runtime.setInterruptHandler(() => Date.now() > deadline);
  const context = runtime.newContext();
  try {
    const result = context.evalCode(`(() => { "use strict";\n${script}\n})()`);
    if (result.error) {
      result.error.dispose();
      throw new Error("绘图脚本执行失败或超过资源限制，请检查语法、计算与返回值。");
    }
    try {
      if (context.typeof(result.value) !== "string") {
        throw new Error("绘图脚本必须 return 完整 SVG 字符串。");
      }
      const svg = context.getString(result.value);
      if (svg.length > 160_000) {
        throw new Error("SVG 超过 160000 字符，请简化图形。");
      }
      return svg;
    } finally {
      result.value.dispose();
    }
  } finally {
    context.dispose();
    runtime.dispose();
  }
}

export function validateSvg(svg: string): string {
  const trimmed = svg.trim();
  if (!trimmed.startsWith("<svg") || !trimmed.endsWith("</svg>")) {
    throw new Error("返回结果必须是完整 <svg>…</svg> 标签。");
  }
  if (/<(?:script|foreignObject|iframe|object|embed)\b|on[a-z]+\s*=|javascript:/i.test(trimmed)) {
    throw new Error("SVG 包含不被允许的脚本或嵌入元素。");
  }
  const doc = new DOMParser({
    errorHandler: {
      warning() {},
      error() {
        throw new Error("SVG XML 语法错误。");
      },
      fatalError() {
        throw new Error("SVG XML 语法错误。");
      },
    },
  }).parseFromString(trimmed, "image/svg+xml");
  const root = doc.documentElement;
  if (!root || root.localName !== "svg") {
    throw new Error("SVG 根元素不正确。");
  }
  return trimmed;
}

export async function renderDiagramToBook(
  bookId: string,
  script: string,
): Promise<{ imageId: string; imageUrl: string; scriptUrl: string }> {
  const book = await prisma.book.findFirst({
    where: { id: bookId, deletedAt: null },
    select: { id: true },
  });
  if (!book) throw new Error("书籍不存在或已删除");

  const svg = validateSvg(await executeSvgScript(script));
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: 1440 },
    background: "#ffffff",
  });
  const pngBuffer = Buffer.from(resvg.render().asPng());
  const imageId = randomUUID();
  const dir = knowledgeMapDirectoryPath(bookId);
  await atomicWrite(join(dir, `${imageId}.png`), pngBuffer);
  await atomicWrite(join(dir, `${imageId}.js`), script);

  const encodedBookId = encodeURIComponent(bookId);
  return {
    imageId,
    imageUrl: `/api/books/${encodedBookId}/knowledge-maps/${imageId}`,
    scriptUrl: `/api/books/${encodedBookId}/knowledge-maps/${imageId}/script`,
  };
}
