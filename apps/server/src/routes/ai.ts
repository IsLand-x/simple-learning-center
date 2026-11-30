import { zValidator } from "@hono/zod-validator";
import { discoverModelsInputSchema, startAiJobInputSchema } from "@learning-center/shared";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { decryptSecret } from "../crypto.js";
import { prisma } from "../db.js";
import { requireAuth, type AppEnv } from "../middleware/auth.js";
import { aiJobManager } from "../services/ai-jobs.js";
import { discoverModels } from "../services/ai-runtime.js";

const AI_STREAM_UPDATE_INTERVAL_MS = 32;

export const aiRoutes = new Hono<AppEnv>();

aiRoutes.use("*", requireAuth);

aiRoutes.post("/models/discover", zValidator("json", discoverModelsInputSchema), async (c) => {
  const ownerId = c.get("ownerId");
  const input = c.req.valid("json");
  let apiKey = input.apiKey;
  if (!apiKey && input.providerId) {
    const existing = await prisma.aiProviderConfig.findFirst({
      where: { id: input.providerId, ownerId },
      select: { apiKeyEnc: true },
    });
    if (existing?.apiKeyEnc) {
      apiKey = decryptSecret(existing.apiKeyEnc, "ai-provider");
    }
  }
  const result = await discoverModels({ baseUrl: input.baseUrl, apiKey }, c.req.raw.signal);
  return c.json(result);
});

aiRoutes.post("/jobs", zValidator("json", startAiJobInputSchema), async (c) => {
  const ownerId = c.get("ownerId");
  const input = c.req.valid("json");
  const job = await aiJobManager.start(ownerId, input);
  return c.json(job, 202);
});

aiRoutes.get("/jobs", (c) => {
  const ownerId = c.get("ownerId");
  const jobs = aiJobManager.list(ownerId, {
    bookId: c.req.query("bookId"),
    conversationId: c.req.query("conversationId"),
  });
  return c.json({ jobs });
});

aiRoutes.get("/jobs/:jobId", (c) => {
  const ownerId = c.get("ownerId");
  return c.json(aiJobManager.get(ownerId, c.req.param("jobId")));
});

aiRoutes.delete("/jobs/:jobId", (c) => {
  const ownerId = c.get("ownerId");
  return c.json(aiJobManager.cancel(ownerId, c.req.param("jobId")));
});

aiRoutes.get("/jobs/:jobId/events", (c) => {
  const ownerId = c.get("ownerId");
  const jobId = c.req.param("jobId");
  aiJobManager.get(ownerId, jobId);
  c.header("X-Accel-Buffering", "no");

  return streamSSE(c, async (stream) => {
    let latestJob: ReturnType<typeof aiJobManager.get> | undefined;
    let wake: (() => void) | undefined;
    let stopped = false;

    const notify = () => {
      wake?.();
      wake = undefined;
    };

    const unsubscribe = aiJobManager.subscribe(ownerId, jobId, (job) => {
      latestJob = job;
      notify();
    });

    stream.onAbort(() => {
      stopped = true;
      notify();
    });

    try {
      while (!stopped) {
        if (!latestJob) {
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
        }
        const job = latestJob;
        latestJob = undefined;
        if (!job || stopped) continue;

        await stream.writeSSE({
          event: "job",
          id: String(job.revision),
          data: JSON.stringify(job),
        });
        if (!["queued", "running"].includes(job.status)) return;
        await stream.sleep(AI_STREAM_UPDATE_INTERVAL_MS);
      }
    } finally {
      unsubscribe();
    }
  });
});
