import { serve } from "@hono/node-server";
import { app } from "./app.js";
import { bootstrapOwner } from "./auth.js";
import { initDatabase, prisma } from "./db.js";
import { env } from "./env.js";
import { initializeDataDirectories } from "./lib/files.js";
import { migrateV1DataIfNeeded } from "./migrate-v1.js";

async function main() {
  await initializeDataDirectories();
  await initDatabase();
  const ownerId = await bootstrapOwner();
  await migrateV1DataIfNeeded(ownerId);

  const server = serve(
    {
      fetch: app.fetch,
      port: env.PORT,
    },
    (info) => {
      console.log(`[server] Learning Center API listening on http://0.0.0.0:${info.port}`);
    },
  );

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log("[server] Shutting down...");

    const forceExitTimer = setTimeout(() => {
      console.error("[server] Graceful shutdown timed out, forcing exit");
      process.exit(1);
    }, 8000);
    forceExitTimer.unref();

    try {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        if ("closeIdleConnections" in server && typeof server.closeIdleConnections === "function") {
          server.closeIdleConnections();
        }
        if ("closeAllConnections" in server && typeof server.closeAllConnections === "function") {
          server.closeAllConnections();
        }
      });

      await prisma.$disconnect();
      clearTimeout(forceExitTimer);
      process.exit(0);
    } catch (err) {
      console.error("[server] Error during shutdown:", err);
      clearTimeout(forceExitTimer);
      process.exit(1);
    }
  };

  process.on("SIGINT", () => {
    void shutdown();
  });
  process.on("SIGTERM", () => {
    void shutdown();
  });
}

main().catch((err) => {
  console.error("[server] Failed to start:", err);
  process.exit(1);
});
