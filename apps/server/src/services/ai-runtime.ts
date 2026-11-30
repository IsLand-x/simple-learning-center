import { createModels, createProvider, envApiKeyAuth } from "@earendil-works/pi-ai";
import type { Api, Model, Models } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import type { AiReasoningEffort } from "@learning-center/shared";
import { z } from "zod";
import { statusError } from "../lib/errors.js";

export interface RuntimeAiProvider {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  models: string[];
}

export interface PiRuntime {
  models: Models;
  model: Model<Api>;
}

export type PiReasoningLevel = Exclude<AiReasoningEffort, "auto">;

export function toPiReasoning(effort?: AiReasoningEffort): PiReasoningLevel | undefined {
  if (!effort || effort === "auto") return undefined;
  return effort;
}

function normalizeBaseUrl(baseUrl: string) {
  const normalized = baseUrl.trim().replace(/\/+$/, "");
  return normalized.endsWith("/chat/completions")
    ? normalized.slice(0, -"/chat/completions".length)
    : normalized;
}

export function createOpenAICompatiblePiRuntime(
  config: RuntimeAiProvider,
  modelId: string,
  reasoningEffort?: PiReasoningLevel,
): PiRuntime {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const providerId = `learning-center:${config.id || "openai-compatible"}`;
  const modelSignature = `${config.name || ""} ${baseUrl} ${modelId}`.toLowerCase();
  const isKimiK3 = /(?:^|[\s/:])kimi-k3(?:$|[-_.])/.test(modelSignature);
  const piModel: Model<"openai-completions"> = {
    id: modelId,
    name: modelId,
    api: "openai-completions",
    provider: providerId,
    baseUrl,
    reasoning: Boolean(reasoningEffort),
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 128_000,
    maxTokens: 16_384,
    compat: {
      supportsStore: false,
      supportsDeveloperRole: false,
      supportsReasoningEffort: Boolean(reasoningEffort),
      ...(isKimiK3
        ? {
            thinkingFormat: "openai",
            requiresReasoningContentOnAssistantMessages: true,
            deferredToolsMode: "kimi",
          }
        : {}),
      supportsStrictMode: false,
    },
  };
  const models = createModels();
  models.setProvider(
    createProvider({
      id: providerId,
      name: config.name || "OpenAI Compatible",
      baseUrl,
      auth: {
        apiKey: envApiKeyAuth(`${config.name || "OpenAI Compatible"} API Key`, []),
      },
      models: [piModel],
      api: openAICompletionsApi(),
    }),
  );
  const registeredModel = models.getModel(providerId, modelId);
  if (!registeredModel) throw new Error("Pi AI 未能注册所选模型");
  return { models, model: registeredModel };
}

const listSchema = z.object({ data: z.array(z.unknown()).max(10000) });
const modelSchema = z.object({ id: z.string().trim().min(1).max(512) });
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

function providerUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw statusError(400, "API 地址格式不正确");
  }
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw statusError(400, "请填写 HTTP 或 HTTPS API 地址，不要包含账号、查询参数或片段");
  }
  url.pathname = url.pathname.replace(/\/+$/, "").replace(/\/(?:chat\/completions|models)$/, "");
  return url.href.replace(/\/+$/, "");
}

async function readModels(response: Response) {
  if (Number(response.headers.get("content-length")) > MAX_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw statusError(502, "供应商返回的模型列表过大，请手动填写模型", { expose: true });
  }
  const reader = response.body?.getReader();
  if (!reader) throw statusError(502, "供应商未返回模型列表", { expose: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw statusError(502, "供应商返回的模型列表过大，请手动填写模型", { expose: true });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw statusError(502, "供应商未返回有效的 JSON 模型列表，请检查 API 地址或手动填写", {
      expose: true,
    });
  }
  const parsed = listSchema.safeParse(payload);
  if (!parsed.success) {
    throw statusError(502, "供应商未返回 OpenAI 兼容的模型列表，请手动填写模型", { expose: true });
  }
  const models = [
    ...new Set(
      parsed.data.data.flatMap((item) => {
        const model = modelSchema.safeParse(item);
        return model.success ? [model.data.id] : [];
      }),
    ),
  ];
  if (!models.length) {
    throw statusError(502, "供应商没有返回可用模型，请确认 API Key 权限或手动填写模型", {
      expose: true,
    });
  }
  return models;
}

export async function discoverModels(
  input: { baseUrl: string; apiKey?: string },
  signal?: AbortSignal,
) {
  const apiKey = input.apiKey?.trim() ?? "";
  if (/[\r\n]/.test(apiKey)) {
    throw statusError(400, "API Key 格式不正确");
  }
  const baseUrl = providerUrl(input.baseUrl);
  const candidates = new URL(baseUrl).pathname === "/" ? [baseUrl, `${baseUrl}/v1`] : [baseUrl];
  const timeout = AbortSignal.timeout(15000);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  for (const [index, candidate] of candidates.entries()) {
    try {
      const response = await fetch(`${candidate}/models`, {
        headers: {
          Accept: "application/json",
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        redirect: "manual",
        signal: requestSignal,
      });
      if (!response.ok) {
        await response.body?.cancel();
        if ([404, 405].includes(response.status)) continue;
        const message = [401, 403].includes(response.status)
          ? "供应商拒绝访问，请检查 API Key 和模型列表权限"
          : response.status >= 300 && response.status < 400
            ? "模型列表地址发生重定向，请填写供应商的最终 API 地址后重试"
            : `检测模型失败（供应商返回 ${response.status}），请稍后重试或手动填写模型`;
        throw statusError(502, message, { expose: true });
      }
      try {
        return { baseUrl: candidate, models: await readModels(response) };
      } catch (error) {
        if (index < candidates.length - 1 && !requestSignal.aborted) continue;
        throw error;
      }
    } catch (error) {
      if (error && typeof error === "object" && "status" in error) throw error;
      throw statusError(
        502,
        timeout.aborted ? "检测模型超时，请稍后重试" : "无法连接供应商，请检查 API 地址和网络",
        { expose: true },
      );
    }
  }
  throw statusError(502, "该地址不提供模型列表，请检查 API 版本路径或手动填写模型", {
    expose: true,
  });
}
