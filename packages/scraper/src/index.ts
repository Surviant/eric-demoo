export interface ScrapeRequest {
  storeId: string;
  website: string;
  /** Used only to recognise the store's own name in the brand field. */
  storeName?: string;
  city?: string;
  onProgress?: (progress: ScrapeProgress) => void;
}

export interface ScrapeProgress {
  step: "reading_site" | "finding_brands" | "checking_prices";
  detail: string;
}

export interface ScrapedProduct {
  brand: string;
  title: string;
  price: number | null;
  isSale: boolean;
  evidenceUrl: string;
}

export interface ScrapeResult {
  storeId: string;
  pagesVisited: string[];
  products: ScrapedProduct[];
  warnings: string[];
  /** Only ever an address published on a page we read. */
  contactEmail?: string | null;
}

export interface StoreScraper {
  scrape(request: ScrapeRequest): Promise<ScrapeResult>;
}

export interface FetchedPage {
  url: string;
  html: string;
}

export interface PageFetcher {
  fetchPage(url: string): Promise<FetchedPage>;
  /** Optional: plain text or JSON from the same public site. */
  fetchText?(url: string): Promise<string>;
}

export { SafePageFetcher, SiteBusyError } from "./safe-fetcher.js";
export { WebsiteStoreScraper } from "./website-scraper.js";
export { assertPublicHttpUrl } from "./url-safety.js";
