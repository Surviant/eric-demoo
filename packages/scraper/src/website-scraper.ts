import type { PageFetcher, ScrapedProduct, ScrapeProgress, ScrapeRequest, ScrapeResult, StoreScraper } from "./index.js";
import { cleanBrand, parseCatalog, readCurrency } from "./catalog.js";
import { discoverCollections, discoverDenimLinks, extractProducts, findContactEmail, findContactLink, mergeProduct, productKey } from "./parser.js";
import { parseRobots } from "./robots.js";
import { SiteBusyError } from "./safe-fetcher.js";

const MAX_CATALOGS = 3;
const DENIM_PATH = /denim|jeans?\b/i;
const TROUSER_PATH = /pants?\b|bottoms?\b|trousers?\b/i;
const OTHER_PATH = /service|repair|jacket|short|skirt|shirt|sweat|dress|sale/i;
const SOCIAL_HOST = /(^|\.)(instagram\.com|facebook\.com|tiktok\.com|x\.com|twitter\.com|pinterest\.com)$/i;

export class WebsiteStoreScraper implements StoreScraper {
  constructor(private readonly fetcher: PageFetcher, private readonly maxPages = 8) {}

  async scrape(request: ScrapeRequest): Promise<ScrapeResult> {
    const report = (step: ScrapeProgress["step"], detail: string) => request.onProgress?.({ step, detail });
    const pagesVisited: string[] = [];
    const warnings: string[] = [];
    const requested = new URL(request.website);
    if (SOCIAL_HOST.test(requested.hostname)) throw new Error("A social profile is not a readable store website");

    report("reading_site", `Opening ${new URL(request.website).hostname}`);
    const allowed = await this.#robots(request.website);
    const permitted = (url: string) => allowed(new URL(url).pathname + new URL(url).search);
    if (!permitted(request.website)) throw new Error("The site's robots.txt asks us not to read this page");
    const home = await this.fetcher.fetchPage(request.website);
    if (!sameSite(requested.hostname, new URL(home.url).hostname)) throw new Error("The store redirected to another website");
    const language = home.html.match(/<html\b[^>]*\blang=["']?([a-z-]+)/i)?.[1]?.toLowerCase();
    if (language && !language.startsWith("en")) throw new Error(`The store page is not in English (${language})`);
    pagesVisited.push(home.url);
    const origin = new URL(home.url).origin;
    const currency = readCurrency(home.html);

    const links = discoverDenimLinks(home.html, home.url, 40).filter(permitted);
    report("finding_brands", "Looking for the denim pages");
    let products = await this.#readCatalogs(home, permitted, pagesVisited, warnings, (path) => report("finding_brands", `Reading ${path}`));

    if (products.size === 0) {
      products = new Map();
      collect(products, extractProducts(home.html, home.url));
      for (const url of links.filter((link) => link !== home.url).slice(0, this.maxPages - 1)) {
        report("finding_brands", `Reading ${new URL(url).pathname}`);
        try {
          const page = await this.fetcher.fetchPage(url);
          pagesVisited.push(page.url);
          collect(products, extractProducts(page.html, page.url));
        } catch (error) {
          if (error instanceof SiteBusyError) throw error;
          warnings.push(describe(url, error));
        }
      }
    }

    report("checking_prices", `Checking prices on ${products.size} style${products.size === 1 ? "" : "s"}`);
    const inDollars = currency == null || currency === "USD";
    if (!inDollars) warnings.push(`Prices were shown in ${currency}, so they were left out`);
    const store = { origin, ...(request.storeName ? { name: request.storeName } : {}), ...(request.city ? { city: request.city } : {}) };
    const cleaned = [...products.values()].map((product) => ({
      ...product,
      brand: cleanBrand(product, store),
      price: inDollars ? product.price : null
    }));

    return { storeId: request.storeId, pagesVisited, products: cleaned, warnings, contactEmail: await this.#contact(home, permitted, pagesVisited) };
  }

  async #robots(website: string): Promise<(path: string) => boolean> {
    if (!this.fetcher.fetchText) return () => true;
    try {
      return parseRobots(await this.fetcher.fetchText(new URL("/robots.txt", website).toString()));
    } catch {
      return () => true; // No readable robots.txt means no published restrictions.
    }
  }

  async #readCatalogs(
    home: { url: string; html: string }, permitted: (url: string) => boolean,
    pagesVisited: string[], warnings: string[], onRead: (path: string) => void
  ): Promise<Map<string, ScrapedProduct>> {
    const found = new Map<string, ScrapedProduct>();
    if (!this.fetcher.fetchText || !/cdn\.shopify|Shopify\./.test(home.html)) return found;
    const origin = new URL(home.url).origin;
    const linked = discoverCollections(home.html, home.url).filter((path) => !OTHER_PATH.test(path));
    const read = async (paths: string[], denimOnly: boolean): Promise<void> => {
      let used = 0;
      for (const path of [...new Set(paths)].slice(0, MAX_CATALOGS + 2)) {
        const url = `${origin}${path}/products.json?limit=250`;
        if (used >= MAX_CATALOGS) break;
        if (!permitted(url)) continue;
        onRead(path);
        try {
          const batch = parseCatalog(JSON.parse(await this.fetcher.fetchText!(url)), origin, denimOnly);
          if (batch.length === 0) continue;
          used += 1;
          pagesVisited.push(`${origin}${path}`);
          collect(found, batch);
        } catch (error) {
          if (error instanceof SiteBusyError) throw error;
          if (linked.includes(path)) warnings.push(describe(url, error));
        }
      }
    };
    await read([...linked.filter((path) => DENIM_PATH.test(path)), "/collections/denim", "/collections/jeans"], true);
    // No denim section: look through trousers, then everything, keeping only items that say they are jeans.
    if (found.size === 0) await read([...linked.filter((path) => TROUSER_PATH.test(path)), "/collections/all"], false);
    return found;
  }

  async #contact(home: { url: string; html: string }, permitted: (url: string) => boolean, pagesVisited: string[]): Promise<string | null> {
    const direct = findContactEmail(home.html);
    if (direct) return direct;
    const link = findContactLink(home.html, home.url);
    if (!link || !permitted(link)) return null;
    try {
      const page = await this.fetcher.fetchPage(link);
      pagesVisited.push(page.url);
      return findContactEmail(page.html);
    } catch {
      return null; // A missing contact page never fails the research.
    }
  }
}

function collect(into: Map<string, ScrapedProduct>, batch: ScrapedProduct[]): void {
  for (const product of batch) into.set(productKey(product), mergeProduct(into.get(productKey(product)), product));
}

const describe = (url: string, error: unknown): string => `${url}: ${error instanceof Error ? error.message : "Unknown fetch error"}`;

function sameSite(left: string, right: string): boolean {
  const root = (hostname: string) => hostname.toLowerCase().split(".").filter(Boolean).slice(-2).join(".");
  return root(left) === root(right);
}
