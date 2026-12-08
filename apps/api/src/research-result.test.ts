import test from "node:test";
import assert from "node:assert/strict";
import type { Store } from "@eric-demo/contracts";
import { buildResearchResult } from "./research-result.js";

const store: Store = { id: "s1", name: "Demo", website: "https://example.com", researchUrl: "https://example.com/denim", city: "Los Angeles, CA", segment: "womens_mid", status: "researching", statusNote: null, createdAt: "2026-12-08T00:00:00Z", updatedAt: "2026-12-08T00:00:00Z", verifiedOn: "2026-12-08", verificationUrl: "https://example.com/denim" };

test("excludes sale items and calculates margin only with three full-price styles", () => {
  const result = buildResearchResult(store, {
    storeId: "s1", pagesVisited: ["https://example.com/denim"], warnings: [], products: [
      { brand: "Pistola", title: "Jean 1", price: 148, isSale: false, evidenceUrl: "https://example.com/1" },
      { brand: "Pistola", title: "Jean 2", price: 158, isSale: false, evidenceUrl: "https://example.com/2" },
      { brand: "Pistola", title: "Jean 3", price: 168, isSale: false, evidenceUrl: "https://example.com/3" },
      { brand: "Pistola", title: "Sale Jean", price: 80, isSale: true, evidenceUrl: "https://example.com/4" },
      { brand: "Mavi", title: "One Jean", price: 128, isSale: false, evidenceUrl: "https://example.com/5" }
    ]
  }, 55, "2026-12-08T00:00:00Z");

  const pistola = result.brands.find((brand) => brand.brand === "Pistola");
  const mavi = result.brands.find((brand) => brand.brand === "Mavi");
  assert.equal(pistola?.typicalPrice, 158);
  assert.deepEqual(pistola?.storeCostRange, [63.2, 79]);
  assert.equal(mavi?.typicalPrice, null);
  assert.equal(mavi?.marginNote, "Not enough full-price information");
  assert.match(result.summary[1] ?? "", /1 sale item excluded/);
});

test("keeps research usable when a typical shelf price is below demo wholesale", () => {
  const result = buildResearchResult(store, {
    storeId: "s1", pagesVisited: ["https://example.com/denim"], warnings: [], products: [
      { brand: "Budget", title: "Jean 1", price: 40, isSale: false, evidenceUrl: "https://example.com/1" },
      { brand: "Budget", title: "Jean 2", price: 45, isSale: false, evidenceUrl: "https://example.com/2" },
      { brand: "Budget", title: "Jean 3", price: 50, isSale: false, evidenceUrl: "https://example.com/3" }
    ]
  }, 55, "2026-12-08T00:00:00Z");
  assert.equal(result.brands[0]?.typicalPrice, 45);
  assert.equal(result.brands[0]?.ericLineMargin, null);
  assert.match(result.brands[0]?.marginNote ?? "", /not above/);
});
