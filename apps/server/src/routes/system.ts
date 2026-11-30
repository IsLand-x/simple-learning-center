import { Hono } from "hono";
import { env } from "../env.js";
import { requireAuth, type AppEnv } from "../middleware/auth.js";

export const systemRoutes = new Hono<AppEnv>();

systemRoutes.use("*", requireAuth);

systemRoutes.get("/version", (c) => {
  return c.json({
    versionInfo: {
      version: "2.0.0",
      revision: env.GIT_SHA,
      buildTime: env.BUILD_TIME,
      nodeVersion: process.version,
    },
  });
});
