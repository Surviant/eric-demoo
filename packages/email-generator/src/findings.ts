import type { BrandResearch, Finding, FindingKey, ResearchResult } from "@eric-demo/contracts";

export const UNKNOWN_BRAND = "Couldn't determine";

export interface Evidence {
  brands: string[];
  priceRange: readonly [number, number] | null;
  margin: { shelfPrice: number; storeDollars: readonly [number, number]; storePercent: readonly [number, number]; ericDollars: number; ericPercent: number } | null;
}

/** Collects only what the ticked findings allow. A draft never sees anything else. */
export function collectEvidence(research: ResearchResult, selected: readonly FindingKey[]): Evidence {
  const allowed = new Set(selected);
  const byStyles = [...research.brands].sort((a, b) => b.stylesSeen - a.stylesSeen || a.brand.localeCompare(b.brand));
  const named = byStyles.filter((brand) => brand.brand !== UNKNOWN_BRAND).slice(0, 3);
  // When brands are named, the prices beside them must be those brands' prices.
  const priced = allowed.has("brands") && named.some((brand) => brand.lowestPrice != null) ? named : byStyles;
  const lows = priced.flatMap((brand) => brand.lowestPrice ?? []);
  const highs = priced.flatMap((brand) => brand.highestPrice ?? []);
  const best = byStyles.find(favoursEric);
  return {
    brands: allowed.has("brands") ? named.map((brand) => brand.brand) : [],
    priceRange: allowed.has("prices") && lows.length > 0 ? [Math.min(...lows), Math.max(...highs)] : null,
    margin: allowed.has("margin") && best ? {
      shelfPrice: best.typicalPrice!,
      storeDollars: best.storeMargin!.dollarsPerPair,
      storePercent: best.storeMargin!.percent,
      ericDollars: best.ericLineMargin!.dollarsPerPair[0],
      ericPercent: best.ericLineMargin!.percent[0]
    } : null
  };
}

/** What the website can offer as tick boxes, with a reason for anything that can't be used. */
export function listFindings(research: ResearchResult): Finding[] {
  const all = collectEvidence(research, ["brands", "prices", "margin"]);
  const compared = research.brands.some((brand) => brand.ericLineMargin);
  return [
    finding("brands", all.brands.length > 0 ? `They carry ${joinWords(all.brands)}.` : null, "The site doesn't say which brands these are."),
    finding("prices", all.priceRange ? `Full-price jeans run ${priceWords(all.priceRange)}.` : null, "No full-price styles with a US dollar price."),
    finding("margin", all.margin
      ? `At ${dollars(all.margin.shelfPrice)}, they keep about ${dollars(all.margin.storeDollars[0])} to ${dollars(all.margin.storeDollars[1])} a pair. Your line would leave about ${dollars(all.margin.ericDollars)}.`
      : null,
    compared ? "At these shelf prices your line doesn't clearly beat what they keep now." : "Needs a known brand with at least three full-price styles.")
  ];
}

const favoursEric = (brand: BrandResearch): boolean =>
  brand.typicalPrice != null && brand.storeMargin != null && brand.ericLineMargin != null
  && brand.ericLineMargin.percent[0] > brand.storeMargin.percent[1];

const finding = (key: FindingKey, text: string | null, reason: string): Finding =>
  ({ key, available: text != null, text, reason: text == null ? reason : null });

export const dollars = (value: number): string => `$${Math.round(value).toLocaleString("en-US")}`;
export const priceWords = ([low, high]: readonly [number, number]): string =>
  Math.round(low) === Math.round(high) ? `at ${dollars(low)}` : `from ${dollars(low)} to ${dollars(high)}`;
export const joinWords = (words: readonly string[]): string =>
  words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
