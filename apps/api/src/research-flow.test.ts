import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { StoreScraper } from "@eric-demo/scraper";
import { openDatabase } from "./database.js";
import { Repository } from "./repository.js";
import { ResearchService } from "./research-service.js";
import { createHttpServer } from "./http-server.js";

const fixtureScraper: StoreScraper = {
  async scrape(request) {
    return {
      storeId: request.storeId,
      pagesVisited: [`${request.website}/collections/denim`],
      warnings: [],
      products: [
        { brand: "Pistola", title: "Lennon Jeans", price: 148, isSale: false, evidenceUrl: `${request.website}/1` },
        { brand: "Pistola", title: "Cassie Jeans", price: 158, isSale: false, evidenceUrl: `${request.website}/2` },
        { brand: "Pistola", title: "Charlie Jeans", price: 168, isSale: false, evidenceUrl: `${request.website}/3` },
        { brand: "Pistola", title: "Sale Jeans", price: 80, isSale: true, evidenceUrl: `${request.website}/4` }
      ]
    };
  }
};

test("one store completes end to end through the HTTP API", async () => {
  const database = openDatabase(":memory:");
  const now = new Date().toISOString();
  database.prepare(`INSERT INTO stores(id, name, website, research_url, city, segment, status, created_at, updated_at, verified_on, verification_url)
    VALUES ('store_1', 'Fixture Boutique', 'https://boutique.example', 'https://boutique.example/denim', 'Los Angeles, CA', 'womens_mid', 'not_started', ?, ?, '2026-12-08', 'https://boutique.example/denim')`
  ).run(now, now);
  const repository = new Repository(database);
  const service = new ResearchService(repository, fixtureScraper);
  const server = createHttpServer(repository, service);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${address.port}/api/v1`;
    const stores = await fetch(`${base}/stores`).then((response) => response.json()) as { stores: unknown[] };
    assert.equal(stores.stores.length, 16);

    const started = await fetch(`${base}/stores/store_1/research`, { method: "POST" }).then((response) => response.json()) as { runId: string };
    let run = repository.getResearchRun(started.runId);
    for (let attempt = 0; attempt < 50 && run?.state === "running"; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      run = repository.getResearchRun(started.runId);
    }
    assert.equal(run?.state, "completed");
    assert.equal(run?.result?.brands[0]?.typicalPrice, 158);

    const shown = await fetch(`${base}/stores/store_1/research`).then((response) => response.json()) as { shown: { brands: unknown[] } };
    assert.equal(shown.shown.brands.length, 1);
    assert.equal(repository.getStore("store_1")?.status, "research_ready");
  } finally {
    server.close();
    database.close();
  }
});
