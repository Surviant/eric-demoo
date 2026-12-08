import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "./database.js";
import { LocalDraftWriter } from "@eric-demo/email-generator";
import { SafePageFetcher, WebsiteStoreScraper } from "@eric-demo/scraper";
import { DraftService } from "./draft-service.js";
import { Repository } from "./repository.js";
import { ResearchService } from "./research-service.js";
import { createHttpServer } from "./http-server.js";

const defaultDatabasePath = fileURLToPath(new URL("../../../data/app.db", import.meta.url));
const databasePath = resolve(process.env.DATABASE_PATH ?? defaultDatabasePath);
const repository = new Repository(openDatabase(databasePath));
repository.failInterruptedResearch(new Date().toISOString());
const timeoutMs = Number(process.env.RUN_TIMEOUT_MS) || 45_000;
const forced = new Set((process.env.FORCE_FAIL ?? "").split(",").map((item) => item.trim().toLowerCase()).filter(Boolean));
const research = new ResearchService(repository, new WebsiteStoreScraper(new SafePageFetcher({ gapMs: 1_200 })), {
  timeoutMs,
  forceFail: forced.has("scan") || forced.has("research")
});
const drafts = new DraftService(repository, new LocalDraftWriter(), { forceFail: forced.has("draft") });
const port = Number(process.env.PORT) || 3000;

createHttpServer(repository, research, drafts, {
  forceSortFailure: forced.has("sort"),
  ...(process.env.TEAM_KEY ? { teamKey: process.env.TEAM_KEY } : {}),
  rateLimitMax: Number(process.env.START_RATE_LIMIT_MAX) || 20,
  rateLimitWindowMs: Number(process.env.START_RATE_LIMIT_WINDOW_MS) || 60_000
}).listen(port, () => {
  console.log(`Park Showroom demo running on http://localhost:${port}`, { databasePath });
});
