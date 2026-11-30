import { bootstrapOwner } from "./auth.js";
import { initDatabase, prisma } from "./db.js";
import { migrateV1DataIfNeeded } from "./migrate-v1.js";

async function main() {
  await initDatabase();
  const ownerId = await bootstrapOwner();
  const force = process.argv.includes("--force");
  const result = await migrateV1DataIfNeeded(ownerId, { force });
  console.log("[migrate-v1-cli] Result:", JSON.stringify(result, null, 2));
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error("[migrate-v1-cli] Failed:", err);
  process.exit(1);
});
