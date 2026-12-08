import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

interface SeedStore {
  id: string; name: string; website: string; researchUrl: string; city: string;
  segment: string; verifiedOn: string; verificationUrl: string;
}

interface SeedResearch {
  storeId: string;
  brands: Array<{ evidenceUrls: string[] }>;
}

test("demo dataset contains 15 unique, reviewed SoCal store records", async () => {
  const file = new URL("../../../data/seeds/stores.json", import.meta.url);
  const stores = JSON.parse(await readFile(file, "utf8")) as SeedStore[];
  assert.equal(stores.length, 15);
  assert.equal(new Set(stores.map((store) => store.id)).size, 15);
  for (const store of stores) {
    assert.match(store.city, /, CA$/);
    assert.equal(new URL(store.website).protocol, "https:");
    assert.equal(new URL(store.researchUrl).protocol, "https:");
    assert.equal(store.verifiedOn, "2026-12-08");
    assert.ok(store.verificationUrl.startsWith("https://"));
  }
});

test("every demo store has one evidence-backed saved research result", async () => {
  const storesFile = new URL("../../../data/seeds/stores.json", import.meta.url);
  const researchFile = new URL("../../../data/seeds/research.json", import.meta.url);
  const stores = JSON.parse(await readFile(storesFile, "utf8")) as SeedStore[];
  const research = JSON.parse(await readFile(researchFile, "utf8")) as SeedResearch[];

  assert.equal(research.length, 15);
  assert.equal(new Set(research.map((result) => result.storeId)).size, 15);
  assert.deepEqual(
    research.map((result) => result.storeId).sort(),
    stores.map((store) => store.id).sort()
  );
  for (const result of research) {
    for (const brand of result.brands) {
      assert.ok(brand.evidenceUrls.length > 0);
      for (const evidenceUrl of brand.evidenceUrls) {
        assert.equal(new URL(evidenceUrl).protocol, "https:");
      }
    }
  }
});
