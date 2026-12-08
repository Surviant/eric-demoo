import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "./database.js";
import { SafePageFetcher, WebsiteStoreScraper } from "@eric-demo/scraper";
import { Repository } from "./repository.js";
import { ResearchService } from "./research-service.js";
import { createHttpServer } from "./http-server.js";

const defaultDatabasePath = fileURLToPath(new URL("../../../data/app.db", import.meta.url));
const databasePath = resolve(process.env.DATABASE_PATH ?? defaultDatabasePath);
const repository = new Repository(openDatabase(databasePath));
repository.failInterruptedResearch(new Date().toISOString());
const timeoutMs = Number(process.env.RUN_TIMEOUT_MS) || 45_000;
const research = new ResearchService(repository, new WebsiteStoreScraper(new SafePageFetcher({ gapMs: 1_200 })), { timeoutMs });
const port = Number(process.env.PORT) || 3000;

createHttpServer(repository, research).listen(port, () => {
  console.log(`Park Showroom demo running on http://localhost:${port}`, { databasePath });
});
