import type { ScrapedProduct } from "./index.js";

const JEANS = /\b(jeans?|denim)\b/i;
const PANTS = /\b(pants?|bottoms?|trousers?|legs?|straight|skinny|slim|flares?|bootcut|wide|crop(ped)?|rise|taper(ed)?|relaxed|fit|selvedge|selvage)\b/i;
const WAIST = /\b(2[2-9]|3\d|4[0-4])\b/;
const NOT_A_PAIR = /\b(jackets?|shirts?|shackets?|tops?|tees?|t-shirts?|dress(es)?|skirts?|skorts?|shorts?|vests?|hats?|caps?|bags?|totes?|belts?|overalls?|coats?|blazers?|rompers?|jumpsuits?|sweaters?|hoodies?|sneakers?|shoes?|boots?|flight suits?|gift cards?|repair|hemming)\b/i;

/** Reads a store's public product feed (`/collections/<name>/products.json`). */
export function parseCatalog(payload: unknown, origin: string, fromDenimCollection: boolean): ScrapedProduct[] {
  const items = (payload as { products?: unknown } | null)?.products;
  if (!Array.isArray(items)) return [];
  const products: ScrapedProduct[] = [];
  for (const item of items as Array<Record<string, unknown>>) {
    const title = String(item.title ?? "").replace(/\s+/g, " ").trim();
    const handle = String(item.handle ?? "");
    const label = `${title} ${String(item.product_type ?? "")}`;
    const variants = Array.isArray(item.variants) ? item.variants as Array<Record<string, unknown>> : [];
    // Many brands name a style without saying "jeans", but only trousers are sold by waist size.
    const isPair = JEANS.test(label) || (fromDenimCollection && (PANTS.test(label) || variants.some((entry) => WAIST.test(String(entry.title ?? "")))));
    if (!title || !handle || NOT_A_PAIR.test(label) || !isPair) continue;
    const variant = variants.find((entry) => entry.available !== false) ?? variants[0];
    const price = positive(variant?.price);
    const compareAt = positive(variant?.compare_at_price);
    products.push({
      brand: String(item.vendor ?? "").replace(/\s+/g, " ").trim(),
      title,
      price,
      isSale: price != null && compareAt != null && compareAt > price,
      evidenceUrl: new URL(`/products/${encodeURIComponent(handle)}`, origin).toString()
    });
  }
  return products;
}

/** The currency the storefront is showing this visitor, or null when the page doesn't say. */
export function readCurrency(html: string): string | null {
  return html.match(/Shopify\.currency\s*=\s*\{[^}]*"active"\s*:\s*"([A-Z]{3})"/)?.[1]
    ?? html.match(/<meta[^>]+property="og:price:currency"[^>]+content="([A-Z]{3})"/i)?.[1]
    ?? null;
}

/**
 * Some stores put their own name, or the name of the style, in the brand field.
 * Those are not brands, so they become "" and are later shown as "Couldn't determine".
 */
export function cleanBrand(product: ScrapedProduct, store: { name?: string; city?: string; origin: string }): string {
  const brand = product.brand.trim();
  const key = squash(brand);
  if (!key) return "";
  const domain = squash(new URL(store.origin).hostname.replace(/^www\./, "").split(".")[0] ?? "");
  const name = squash((store.name ?? "").replace(/^the\s+/i, ""));
  const town = squash((store.city ?? "").split(",")[0] ?? "");
  const bare = squash(brand.replace(/^the\s+/i, ""));
  if ([name, domain].some((own) => own.length > 2 && (bare === own || (bare.length > 5 && (own.startsWith(bare) || bare.startsWith(own)))))) return "";
  if (town.length > 4 && key.includes(town)) return "";
  if (/^the \S+$/i.test(brand) && product.title.toLowerCase().startsWith(brand.toLowerCase())) return "";
  return brand;
}

const squash = (value: string): string => value.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");

function positive(value: unknown): number | null {
  const parsed = Number(value);
  return value != null && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}
