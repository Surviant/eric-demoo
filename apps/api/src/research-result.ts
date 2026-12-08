import type { BrandResearch, ResearchResult, Store } from "@eric-demo/contracts";
import type { ScrapeResult, ScrapedProduct } from "@eric-demo/scraper";
import { calculateMargin } from "@eric-demo/margin-engine";

export function buildResearchResult(store: Store, scrape: ScrapeResult, ericWholesale: number, savedOn: string): ResearchResult {
  const fullPrice = scrape.products.filter((product) => !product.isSale);
  const grouped = new Map<string, ScrapedProduct[]>();
  for (const product of fullPrice) {
    const brand = product.brand.trim() || "Couldn't determine";
    const key = brand.toLowerCase();
    grouped.set(key, [...(grouped.get(key) ?? []), { ...product, brand }]);
  }

  const brands: BrandResearch[] = [...grouped.values()].map((products) => {
    const brand = products[0]?.brand ?? "Couldn't determine";
    const prices = products.map((product) => product.price).filter((price): price is number => price != null).sort((a, b) => a - b);
    const enoughPrices = prices.length >= 3;
    const typicalPrice = enoughPrices ? median(prices) : null;
    const brandKnown = brand !== "Couldn't determine";
    const canCompare = brandKnown && typicalPrice != null && typicalPrice > ericWholesale;
    const margin = canCompare ? calculateMargin({ shelfPrice: typicalPrice, ericWholesale }) : null;
    return {
      brand,
      lowestPrice: prices[0] ?? null,
      highestPrice: prices.at(-1) ?? null,
      typicalPrice,
      stylesSeen: products.length,
      storeCostRange: margin?.storeCostRange ?? null,
      storeMargin: margin?.storeMargin ?? null,
      ericLineMargin: margin?.ericLineMargin ?? null,
      evidenceUrls: [...new Set(products.map((product) => product.evidenceUrl))],
      marginNote: !brandKnown
        ? "Brand couldn't be determined"
        : !enoughPrices
        ? "Not enough full-price information"
        : !canCompare
          ? "Shelf price is not above Eric's demo wholesale price"
          : null
    };
  }).sort((a, b) => a.brand.localeCompare(b.brand));

  const known = brands.filter((brand) => brand.brand !== "Couldn't determine").length;
  const saleCount = scrape.products.length - fullPrice.length;
  return {
    storeId: store.id,
    summary: [
      `${known} denim brand${known === 1 ? "" : "s"} found from ${scrape.pagesVisited.length} page${scrape.pagesVisited.length === 1 ? "" : "s"}.`,
      `${saleCount} sale item${saleCount === 1 ? "" : "s"} excluded from margin estimates.`
    ],
    contactEmail: scrape.contactEmail ?? null,
    brands,
    savedOn
  };
}

function median(values: number[]): number {
  const middle = Math.floor(values.length / 2);
  if (values.length % 2 === 1) return values[middle] ?? 0;
  return ((values[middle - 1] ?? 0) + (values[middle] ?? 0)) / 2;
}
