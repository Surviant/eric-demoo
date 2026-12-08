import test from "node:test";
import assert from "node:assert/strict";
import type { BrandResearch, FindingKey, ResearchResult, Store, ToneStyle } from "@eric-demo/contracts";
import { listFindings, LocalDraftWriter, SRIVANT_TONE_GUIDELINES } from "./index.js";

const store = { id: "s1", name: "Demo Store", segment: "womens_mid" } as Store;
const brand = (name: string, price: number, eric: number): BrandResearch => ({
  brand: name, lowestPrice: price - 10, highestPrice: price + 10, typicalPrice: price, stylesSeen: 4, storeCostRange: [price / 2.5, price / 2],
  storeMargin: { dollarsPerPair: [price / 2, price * 0.6], percent: [50, 60] }, ericLineMargin: { dollarsPerPair: [price - 55, price - 55], percent: [eric, eric] }, evidenceUrls: [], marginNote: null
});
const research = (...brands: BrandResearch[]): ResearchResult => ({ storeId: "s1", summary: [], contactEmail: null, savedOn: "", brands });
const write = (selectedFindings: FindingKey[], extra: { style?: ToneStyle; variation?: number; outreachMessage?: string } = {}) =>
  new LocalDraftWriter().write({ store, research: research(brand("Paige", 200, 73)), selectedFindings, style: "direct", variation: 0, outreachMessage: "Hi {Store name} team,\n\nI'm Eric.", tone: { ...SRIVANT_TONE_GUIDELINES, updatedAt: "2026-12-08T00:00:00Z" }, ...extra });
const text = (set: Awaited<ReturnType<typeof write>>) => Object.values(set).map((email) => `${email.subject}\n${email.body}`).join("\n");

test("a draft uses only the ticked findings", async () => {
  const brands = text(await write(["brands"]));
  assert.match(brands, /Paige/);
  assert.doesNotMatch(brands, /\$|percent/);
  const prices = text(await write(["prices"]));
  assert.match(prices, /\$190 to \$210/);
  assert.doesNotMatch(prices, /Paige|estimate/);
  const margin = text(await write(["margin"]));
  assert.match(margin, /73 percent/);
  assert.doesNotMatch(margin, /Paige|\$/);
});

test("fills in the store, keeps one greeting and one sign-off, and varies on a rewrite", async () => {
  const pasted = await write(["brands"], { outreachMessage: "Hi {Store name} team,\n\nI'm Eric.\n\nThanks,\nEric M" });
  assert.equal(pasted.first.body.match(/Demo Store team/g)?.length, 1);
  assert.ok(pasted.first.body.endsWith("Thanks,\nEric M"));
  assert.doesNotMatch(text(pasted), /\{Store name\}/);
  assert.notEqual(text(await write(["brands"])), text(await write(["brands"], { variation: 1 })));
  assert.notEqual(text(await write(["brands"])), text(await write(["brands"], { style: "warm" })));
});

test("addresses the selected store customer, never a researched brand", async () => {
  const drafts = await write(["brands"], { outreachMessage: "Hi Paige,\n\nI'm Eric." });
  for (const email of Object.values(drafts)) {
    assert.match(email.body, /^Hi Demo Store team,/);
    assert.doesNotMatch(email.body, /^Hi Paige/m);
    assert.match(email.body, /Eric\nPark Showroom$/);
  }
});

test("findings explain why they can't be used", () => {
  const unknown = listFindings(research({ ...brand("Couldn't determine", 200, 73), storeMargin: null, ericLineMargin: null }));
  assert.deepEqual(unknown.map((item) => item.available), [false, true, false]);
  const weak = listFindings(research(brand("Budget", 120, 54)));
  assert.equal(weak[2]?.available, false);
  assert.match(weak[2]?.reason ?? "", /doesn't clearly beat/);
});
