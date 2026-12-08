import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { SafePageFetcher, SiteBusyError, WebsiteStoreScraper, type FetchedPage, type PageFetcher } from "./index.js";
import { assertPublicHttpUrl, isPrivateAddress } from "./url-safety.js";

const home = await readFile(new URL("../test/fixtures/home.html", import.meta.url), "utf8");
const denim = await readFile(new URL("../test/fixtures/denim.html", import.meta.url), "utf8");

class FixtureFetcher implements PageFetcher {
  async fetchPage(url: string): Promise<FetchedPage> {
    const resolved = new URL(url, "https://boutique.example");
    return { url: resolved.toString(), html: resolved.pathname.includes("denim") ? denim : home };
  }
}

test("discovers denim page and extracts full-price and sale products with evidence", async () => {
  const result = await new WebsiteStoreScraper(new FixtureFetcher()).scrape({ storeId: "s1", website: "https://boutique.example" });
  assert.deepEqual(result.pagesVisited, ["https://boutique.example/", "https://boutique.example/collections/denim"]);
  assert.equal(result.products.length, 5);
  assert.equal(result.products.filter((product) => !product.isSale).length, 4);
  assert.ok(result.products.every((product) => product.evidenceUrl.startsWith("https://boutique.example/")));
});

test("blocks private network destinations", async () => {
  await assert.rejects(() => assertPublicHttpUrl("http://internal.test", async () => ["127.0.0.1"]), /Private or local/);
  assert.equal(isPrivateAddress("192.168.1.2"), true);
  assert.equal(isPrivateAddress("8.8.8.8"), false);
});

const shop = (currency: string) => `<script>window.Shopify={};Shopify.currency = {"active":"${currency}","rate":"1.0"};</script>
  <a href="/collections/denim">Denim</a><a href="/pages/contact">Contact</a>`;
const feed = { products: [
  { title: "Dojo Jean", handle: "dojo", vendor: "Paige", product_type: "Jeans", variants: [{ price: "219.00", compare_at_price: null }] },
  { title: "Cindy Jean", handle: "cindy", vendor: "Paige", product_type: "Jeans", variants: [{ price: "120.00", compare_at_price: "239.00" }] },
  { title: "Denim Jacket", handle: "jacket", vendor: "Paige", product_type: "Jackets", variants: [{ price: "300.00" }] },
  { title: "The Briar Jean", handle: "briar", vendor: "The Briar", product_type: "Jeans", variants: [{ price: "118.00" }] },
  { title: "House Jean", handle: "house", vendor: "Demo Boutique", product_type: "Jeans", variants: [{ price: "98.00" }] }
] };
const shopFetcher = (currency = "USD", robots = ""): PageFetcher => ({
  async fetchPage(url) {
    return { url, html: url.includes("contact") ? '<a href="mailto:Hello@demoboutique.example?subject=x">Email</a>' : shop(currency) };
  },
  async fetchText(url) {
    if (url.endsWith("/robots.txt")) return robots;
    if (url.includes("/collections/denim/")) return JSON.stringify(feed);
    throw new Error("Website returned HTTP 404");
  }
});
const request = { storeId: "s2", website: "https://demoboutique.example/", storeName: "Demo Boutique", city: "Los Angeles, CA" };

test("reads the public product feed, keeps jeans only and never treats a style or the store as a brand", async () => {
  const steps: string[] = [];
  const result = await new WebsiteStoreScraper(shopFetcher()).scrape({ ...request, onProgress: ({ step }) => steps.push(step) });
  assert.deepEqual(result.products.map((product) => [product.brand, product.price, product.isSale]), [
    ["Paige", 219, false], ["Paige", 120, true], ["", 118, false], ["", 98, false]
  ]);
  assert.equal(result.contactEmail, "hello@demoboutique.example");
  assert.deepEqual([...new Set(steps)], ["reading_site", "finding_brands", "checking_prices"]);
});

test("leaves prices out when the site is not showing US dollars", async () => {
  const result = await new WebsiteStoreScraper(shopFetcher("INR")).scrape(request);
  assert.ok(result.products.every((product) => product.price === null));
  assert.match(result.warnings.join(), /INR/);
});

test("respects robots.txt", async () => {
  await assert.rejects(() => new WebsiteStoreScraper(shopFetcher("USD", "User-agent: *\nDisallow: /")).scrape(request), /robots/);
  const partly = await new WebsiteStoreScraper(shopFetcher("USD", "User-agent: *\nDisallow: /collections/")).scrape(request);
  assert.equal(partly.products.length, 0);
});

test("rejects social-only, cross-site redirect and explicitly non-English storefronts", async () => {
  await assert.rejects(
    () => new WebsiteStoreScraper(new FixtureFetcher()).scrape({ storeId: "social", website: "https://instagram.com/demo" }),
    /social profile/
  );
  await assert.rejects(
    () => new WebsiteStoreScraper({ fetchPage: async () => ({ url: "https://other.example.net/", html: "<html lang='en'>" }) }).scrape(request),
    /redirected to another website/
  );
  await assert.rejects(
    () => new WebsiteStoreScraper({ fetchPage: async (url) => ({ url, html: "<html lang='fr'><p>Jean</p></html>" }) }).scrape(request),
    /not in English/
  );
});

test("a price beside a size stays a price, and one product page counts once", async () => {
  const html = `<div class="product-card"><a href="/products/a?variant=1"><h3>Straight Jean</h3></a><div class="price"><span>$615</span><span>1</span></div></div>
    <a href="/products/a?variant=2">Straight Jean in black</a>`;
  const result = await new WebsiteStoreScraper({ fetchPage: async (url) => ({ url, html }) }).scrape(request);
  assert.deepEqual(result.products.map((product) => product.price), [615]);
});

test("a denim collection counts styles sold by waist size and skips anything else in it", async () => {
  const items = [
    { title: "Dahlia in Rinse", handle: "dahlia", vendor: "Mother", product_type: "", variants: [{ title: "32 / Rinse", price: "228.00" }] },
    { title: "Jon Schroeder", handle: "print", vendor: "Artist", product_type: "", variants: [{ title: "Default Title", price: "50.00" }] }
  ];
  const fetcher: PageFetcher = { ...shopFetcher(), fetchText: async (url) => url.includes("/collections/denim/") ? JSON.stringify({ products: items }) : "" };
  const result = await new WebsiteStoreScraper(fetcher).scrape(request);
  assert.deepEqual(result.products.map((product) => product.title), ["Dahlia in Rinse"]);
});

test("a busy site fails the run instead of returning half a result", async () => {
  const fetcher: PageFetcher = { ...shopFetcher(), fetchText: async (url) => { if (url.endsWith("/robots.txt")) return ""; throw new SiteBusyError(429); } };
  await assert.rejects(() => new WebsiteStoreScraper(fetcher).scrape(request), /busy/);
});

test("paces requests and asks once more for a page when the site is busy", async () => {
  const times: number[] = [];
  const fetchImpl = (async () => {
    times.push(Date.now());
    return times.length === 1 ? new Response("", { status: 429 }) : new Response("<p>ok</p>", { headers: { "content-type": "text/html" } });
  }) as typeof fetch;
  const fetcher = new SafePageFetcher({ fetchImpl, resolver: async () => ["8.8.8.8"], gapMs: 30 });
  assert.equal((await fetcher.fetchPage("https://shop.example/")).html, "<p>ok</p>");
  await fetcher.fetchPage("https://shop.example/two");
  assert.equal(times.length, 3);
  assert.ok(times[2]! - times[1]! >= 25);
});
