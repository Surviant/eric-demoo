import test from "node:test";
import assert from "node:assert/strict";
import { buildDraftPrompts, SRIVANT_TONE_GUIDELINES } from "./index.js";

test("builds a no-send prompt with only selected evidence", () => {
  const prompts = buildDraftPrompts({
    store: { id: "s1", name: "Demo Store", website: "https://example.com", researchUrl: "https://example.com/denim", city: "Los Angeles, CA", segment: "womens_mid", status: "research_ready", statusNote: null, createdAt: "2026-12-08T00:00:00Z", updatedAt: "2026-12-08T00:00:00Z", verifiedOn: "2026-12-08", verificationUrl: "https://example.com/denim" },
    research: { storeId: "s1", summary: [], contactEmail: null, savedOn: "2026-12-08T00:00:00Z", brands: [{ brand: "Brand A", lowestPrice: 120, highestPrice: 180, typicalPrice: 150, stylesSeen: 5, storeCostRange: [60, 75], storeMargin: { dollarsPerPair: [75, 90], percent: [50, 60] }, ericLineMargin: { dollarsPerPair: [95, 95], percent: [63, 63] }, evidenceUrls: ["https://example.com/denim"], marginNote: null }] },
    selectedFindings: ["brands"],
    outreachMessage: "Hello {Store name}",
    tone: { ...SRIVANT_TONE_GUIDELINES, updatedAt: "2026-12-08T00:00:00Z" }
  });

  assert.match(prompts.system, /exactly three drafts/);
  assert.match(prompts.system, /direct, practical, candid and calm/);
  assert.match(prompts.system, /Sign off as: Eric, Park Showroom/);
  assert.match(prompts.system, /brands are comparison evidence only, never recipients/);
  assert.match(prompts.user, /"noSending": true/);
  assert.match(prompts.user, /"deadline": null/);
  assert.match(prompts.user, /"sender": "Eric Martin at Park Showroom"/);
  assert.match(prompts.user, /Demo Store's buyer or owner/);
  assert.match(prompts.user, /Brand A/);
  assert.doesNotMatch(prompts.user, /"priceRange":/);
});
