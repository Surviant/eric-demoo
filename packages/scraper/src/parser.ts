import * as cheerio from "cheerio";
import type { ScrapedProduct } from "./index.js";

const DENIM_TERMS = /\b(denim|jeans?|jean|straight leg|wide leg|bootcut)\b/i;

export function discoverDenimLinks(html: string, pageUrl: string, limit = 8): string[] {
  const $ = cheerio.load(html);
  const origin = new URL(pageUrl).origin;
  const links = new Set<string>();
  $("a[href]").each((_index, element) => {
    if (links.size >= limit) return false;
    const href = $(element).attr("href");
    const text = `${$(element).text()} ${href ?? ""}`;
    if (!href || !DENIM_TERMS.test(text) || !URL.canParse(href, pageUrl)) return;
    const candidate = new URL(href, pageUrl);
    candidate.hash = "";
    candidate.search = "";
    if (candidate.origin === origin && /^https?:$/.test(candidate.protocol)) links.add(candidate.toString());
  });
  return [...links];
}

export function extractProducts(html: string, pageUrl: string): ScrapedProduct[] {
  const $ = cheerio.load(html);
  const found = new Map<string, ScrapedProduct>();
  // The page's own structured data is read first and is the most reliable, so later matches only fill gaps.
  const products = { set: (key: string, product: ScrapedProduct): void => { found.set(key, mergeProduct(found.get(key), product)); } };

  $('script[type="application/ld+json"]').each((_index, element) => {
    const raw = $(element).text().trim();
    if (!raw) return;
    try {
      visitJsonLd(JSON.parse(raw), (product) => {
        const parsed = parseJsonLdProduct(product, pageUrl);
        if (parsed && DENIM_TERMS.test(`${parsed.title} ${parsed.brand}`)) products.set(productKey(parsed), parsed);
      });
    } catch {
      // Invalid JSON-LD is ignored; DOM extraction below is the fallback.
    }
  });

  $("[data-product-card], .product-card, .grid-product, .product-item").each((_index, element) => {
    const node = $(element);
    const title = clean(node.find("[data-product-title], .product-title, .card__heading, h2, h3").first().text());
    const brand = clean(node.attr("data-brand") ?? node.find("[data-brand], .product-vendor, .vendor").first().text());
    if (!title || !DENIM_TERMS.test(`${title} ${brand}`)) return;
    const link = node.find("a[href]").first().attr("href");
    const evidenceUrl = link ? productUrl(link, pageUrl) : pageUrl;
    const priceText = spacedText(node.find("[data-price], .price, .money").first().html());
    const compareText = clean(node.find(".compare-at-price, s, del").first().text());
    const parsed: ScrapedProduct = {
      brand,
      title,
      price: parsePrice(priceText),
      isSale: Boolean(compareText) || /\bsale\b/i.test(node.attr("class") ?? ""),
      evidenceUrl
    };
    products.set(productKey(parsed), parsed);
  });

  $('a[href*="/products/"]').each((_index, element) => {
    const anchor = $(element);
    const href = anchor.attr("href");
    if (!href) return;
    const title = clean(anchor.attr("aria-label") ?? anchor.attr("title") ?? anchor.text());
    if (!title || !DENIM_TERMS.test(title)) return;
    const container = anchor.closest('li, article, [class*="product"], [class*="card"]').first();
    const context = container.length > 0 ? container : anchor.parent();
    const text = spacedText(context.html());
    const prices = [...new Set([...text.matchAll(/\$\s*([0-9]+(?:\.[0-9]{1,2})?)/g)].map((match) => Number(match[1])))].filter((price) => price > 0);
    const explicitBrand = clean(context.find('[data-brand], .product-vendor, .vendor, .brand, a[href*="/collections/vendors"]').first().text());
    const parsed: ScrapedProduct = {
      brand: explicitBrand,
      title,
      price: prices[0] ?? null,
      isSale: prices.length > 1 || /\b(final sale|sale price|on sale)\b/i.test(text),
      evidenceUrl: productUrl(href, pageUrl)
    };
    products.set(productKey(parsed), parsed);
  });
  return [...found.values()];
}

export function discoverCollections(html: string, pageUrl: string): string[] {
  const $ = cheerio.load(html);
  const paths = new Set<string>();
  for (const element of [pageUrl, ...$("a[href]").toArray().map((item) => $(item).attr("href") ?? "")]) {
    if (!URL.canParse(element, pageUrl)) continue;
    const link = new URL(element, pageUrl);
    const path = link.pathname.match(/^\/collections\/[^/]+/)?.[0];
    if (path && link.origin === new URL(pageUrl).origin) paths.add(path);
  }
  return [...paths];
}

export function mergeProduct(first: ScrapedProduct | undefined, next: ScrapedProduct): ScrapedProduct {
  if (!first) return next;
  return { ...first, brand: first.brand || next.brand, price: first.price ?? next.price, isSale: first.isSale || next.isSale };
}

const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

/** Only returns an address the store published as an email link. */
export function findContactEmail(html: string): string | null {
  const $ = cheerio.load(html);
  for (const element of $('a[href^="mailto:" i]').toArray()) {
    const raw = ($(element).attr("href") ?? "").slice(7).split("?")[0] ?? "";
    let address = raw.trim();
    try { address = decodeURIComponent(raw).trim(); } catch { /* keep the raw text */ }
    if (EMAIL.test(address)) return address.toLowerCase();
  }
  return null;
}

export function findContactLink(html: string, pageUrl: string): string | null {
  const $ = cheerio.load(html);
  for (const element of $("a[href]").toArray()) {
    const href = $(element).attr("href") ?? "";
    if (!/contact/i.test(href) || !URL.canParse(href, pageUrl)) continue;
    const link = new URL(href, pageUrl);
    if (link.origin === new URL(pageUrl).origin) return link.origin + link.pathname;
  }
  return null;
}

/** Drops ?variant= and tracking so each product page counts once. */
function productUrl(href: string, pageUrl: string): string {
  const url = new URL(href, pageUrl);
  if (url.pathname.includes("/products/")) url.search = "";
  url.hash = "";
  return url.toString();
}

function visitJsonLd(value: unknown, onProduct: (product: Record<string, unknown>) => void): void {
  if (Array.isArray(value)) return void value.forEach((item) => visitJsonLd(item, onProduct));
  if (!value || typeof value !== "object") return;
  const record = value as Record<string, unknown>;
  const type = record["@type"];
  if (type === "Product" || (Array.isArray(type) && type.includes("Product"))) onProduct(record);
  for (const nested of Object.values(record)) visitJsonLd(nested, onProduct);
}

function parseJsonLdProduct(product: Record<string, unknown>, pageUrl: string): ScrapedProduct | null {
  const title = clean(String(product.name ?? ""));
  if (!title) return null;
  const brandValue = product.brand;
  const brand = clean(typeof brandValue === "string" ? brandValue : String((brandValue as Record<string, unknown> | undefined)?.name ?? ""));
  const offers = Array.isArray(product.offers) ? product.offers[0] : product.offers;
  const offer = offers && typeof offers === "object" ? offers as Record<string, unknown> : {};
  const url = String(product.url ?? offer.url ?? pageUrl);
  const price = parsePrice(String(offer.price ?? offer.lowPrice ?? ""));
  const highPrice = parsePrice(String(offer.highPrice ?? ""));
  return {
    brand,
    title,
    price,
    isSale: Boolean(price != null && highPrice != null && price < highPrice),
    evidenceUrl: productUrl(url, pageUrl)
  };
}

function parsePrice(value: string): number | null {
  const match = value.replaceAll(",", "").match(/(?:\$|USD\s*)?([0-9]+(?:\.[0-9]{1,2})?)/i);
  if (!match?.[1]) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

const clean = (value: string): string => value.replace(/\s+/g, " ").trim();
/** Keeps neighbouring elements apart, so "$615" next to size "1" never reads as $6151. */
const spacedText = (html: string | null | undefined): string => clean(cheerio.load((html ?? "").replace(/</g, " <")).text());
/** One product page is one style, however many colours or sizes link to it. */
export const productKey = (product: ScrapedProduct): string =>
  (product.evidenceUrl.includes("/products/") ? product.evidenceUrl : `${product.evidenceUrl}|${product.title}`).toLowerCase();
