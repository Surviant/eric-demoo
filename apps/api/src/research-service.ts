import { randomUUID } from "node:crypto";
import { RESEARCH_STEPS, type ResearchRun, type ResearchStep, type Store } from "@eric-demo/contracts";
import { SiteBusyError, type ScrapeResult, type StoreScraper } from "@eric-demo/scraper";
import { buildResearchResult } from "./research-result.js";
import { Repository } from "./repository.js";
import { ApiError } from "./api-error.js";

const ATTEMPTS = 2;
type ReportStep = (current: ResearchStep, detail: string) => void;

export class ResearchService {
  constructor(
    private readonly repository: Repository,
    private readonly scraper: StoreScraper,
    private readonly options: { timeoutMs?: number; retryDelayMs?: number } = {}
  ) {}

  start(storeId: string): { run: ResearchRun; joined: boolean } {
    const store = this.repository.getStore(storeId);
    if (!store) throw new ApiError("STORE_NOT_FOUND", 404);
    const running = this.repository.getRunningResearch(storeId);
    if (running) return { run: running, joined: true };
    const run = this.repository.createResearchRun(`rr_${randomUUID()}`, storeId, new Date().toISOString());
    void this.execute(run.runId, store);
    return { run, joined: false };
  }

  useSaved(storeId: string): void {
    if (!this.repository.getStore(storeId)) throw new ApiError("STORE_NOT_FOUND", 404);
    if (!this.repository.useSavedResearch(storeId, new Date().toISOString())) throw new ApiError("NO_SAVED_RESEARCH", 409);
  }

  private async execute(runId: string, store: Store): Promise<void> {
    const report: ReportStep = (current, detail) => this.repository.updateResearchStep(
      runId, current, RESEARCH_STEPS.slice(0, RESEARCH_STEPS.indexOf(current)), detail, new Date().toISOString());
    let timer: NodeJS.Timeout | undefined;
    try {
      const limit = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new ApiError("TIMED_OUT", 504)), this.options.timeoutMs ?? 45_000);
      });
      const scrape = await Promise.race([this.scrapeWithRetry(store, report), limit]);
      report("comparing_margin", "Comparing estimated margins");
      const result = buildResearchResult(store, scrape, this.repository.getWholesale(store.segment), new Date().toISOString());
      if (result.brands.length === 0) throw new ApiError("NO_DENIM_FOUND", 422);
      this.repository.completeResearch(runId, result, new Date().toISOString());
    } catch (error) {
      const code = error instanceof ApiError ? error.code : "SITE_RESEARCH_FAILED";
      console.error("Research run failed", { runId, storeId: store.id, code, reason: error instanceof Error ? error.message : String(error) });
      this.repository.failResearch(runId, code, new Date().toISOString());
    } finally {
      clearTimeout(timer);
    }
  }

  private async scrapeWithRetry(store: Store, report: ReportStep): Promise<ScrapeResult> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        const scrape = await this.scraper.scrape({
          storeId: store.id, website: store.researchUrl, storeName: store.name, city: store.city,
          onProgress: (progress) => report(progress.step, progress.detail)
        });
        if (scrape.products.length === 0) throw new ApiError("NO_DENIM_FOUND", 422);
        return scrape;
      } catch (error) {
        // Asking again straight away only makes a busy site refuse us for longer.
        if (error instanceof SiteBusyError) throw new ApiError("SITE_BUSY", 503);
        if (attempt >= ATTEMPTS) throw error;
        report("reading_site", "That didn't work. Trying once more");
        await new Promise((resolve) => setTimeout(resolve, this.options.retryDelayMs ?? 5_000));
      }
    }
  }
}
