import type { FetchedPage, PageFetcher } from "./index.js";
import { assertPublicHttpUrl, type HostResolver } from "./url-safety.js";

/** The site asked us to slow down. Whatever was read so far is incomplete, so it must not become a result. */
export class SiteBusyError extends Error {
  constructor(status: number, readonly retryAfterMs: number | null = null) { super(`Website is busy (HTTP ${status})`); }
}

export interface SafePageFetcherOptions {
  fetchImpl?: typeof fetch;
  resolver?: HostResolver;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  /** Pause between requests to the same site, so we read it at a polite pace. */
  gapMs?: number;
}

export class SafePageFetcher implements PageFetcher {
  readonly #fetchImpl: typeof fetch;
  readonly #resolver: HostResolver | undefined;
  readonly #timeoutMs: number;
  readonly #maxBytes: number;
  readonly #maxRedirects: number;
  readonly #gapMs: number;
  readonly #nextSlot = new Map<string, number>();

  constructor(options: SafePageFetcherOptions = {}) {
    this.#fetchImpl = options.fetchImpl ?? fetch;
    this.#resolver = options.resolver;
    this.#timeoutMs = options.timeoutMs ?? 12_000;
    this.#maxBytes = options.maxBytes ?? 3_000_000;
    this.#maxRedirects = options.maxRedirects ?? 3;
    this.#gapMs = options.gapMs ?? 0;
  }

  async #waitTurn(host: string): Promise<void> {
    if (this.#gapMs === 0) return;
    const now = Date.now();
    const slot = Math.max(now, this.#nextSlot.get(host) ?? 0);
    this.#nextSlot.set(host, slot + this.#gapMs);
    if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
  }

  async fetchPage(rawUrl: string): Promise<FetchedPage> {
    const { url, text } = await this.#read(rawUrl, "text/html,application/xhtml+xml", /text\/html|application\/xhtml\+xml/);
    return { url, html: text };
  }

  async fetchText(rawUrl: string): Promise<string> {
    return (await this.#read(rawUrl, "application/json,text/plain", /json|text\/plain/)).text;
  }

  async #read(rawUrl: string, accept: string, acceptable: RegExp): Promise<{ url: string; text: string }> {
    try {
      return await this.#request(rawUrl, accept, acceptable);
    } catch (error) {
      if (!(error instanceof SiteBusyError) || this.#gapMs === 0) throw error;
      const pause = error.retryAfterMs ?? this.#gapMs * 4;
      if (pause > 10_000) throw error; // The site wants a longer break than a run allows, so leave it alone.
      await new Promise((resolve) => setTimeout(resolve, pause));
      return this.#request(rawUrl, accept, acceptable);
    }
  }

  async #request(rawUrl: string, accept: string, acceptable: RegExp): Promise<{ url: string; text: string }> {
    let current = await assertPublicHttpUrl(rawUrl, this.#resolver);
    for (let redirects = 0; redirects <= this.#maxRedirects; redirects += 1) {
      await this.#waitTurn(current.host);
      const response = await this.#fetchImpl(current, {
        redirect: "manual",
        signal: AbortSignal.timeout(this.#timeoutMs),
        headers: {
          "user-agent": "ParkShowroomDemo/1.0 (+website research demo)",
          accept,
          // Ask for the store's US shelf prices wherever this service runs.
          "accept-language": "en-US,en;q=0.9",
          cookie: "localization=US; cart_currency=USD"
        }
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) throw new Error(`Redirect ${response.status} had no location`);
        current = await assertPublicHttpUrl(new URL(location, current).toString(), this.#resolver);
        continue;
      }
      if (response.status === 429 || response.status === 503) throw new SiteBusyError(response.status, Number(response.headers.get("retry-after")) * 1000 || null);
      if (!response.ok) throw new Error(`Website returned HTTP ${response.status}`);
      const contentType = response.headers.get("content-type") ?? "";
      if (!acceptable.test(contentType)) {
        throw new Error(`Unsupported content type: ${contentType || "unknown"}`);
      }
      const declaredLength = Number(response.headers.get("content-length") ?? 0);
      if (declaredLength > this.#maxBytes) throw new Error("Page is too large");
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength > this.#maxBytes) throw new Error("Page is too large");
      return { url: current.toString(), text: new TextDecoder().decode(bytes) };
    }
    throw new Error("Too many redirects");
  }
}
