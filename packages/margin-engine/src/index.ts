export interface MarginInput {
  shelfPrice: number;
  ericWholesale: number;
  markupLow?: number;
  markupHigh?: number;
}

export interface MarginResult {
  storeCostRange: readonly [number, number];
  storeMargin: { dollarsPerPair: readonly [number, number]; percent: readonly [number, number] };
  ericLineMargin: { dollarsPerPair: readonly [number, number]; percent: readonly [number, number] };
}

export function calculateMargin({ shelfPrice, ericWholesale, markupLow = 2, markupHigh = 2.5 }: MarginInput): MarginResult {
  for (const [name, value] of Object.entries({ shelfPrice, ericWholesale, markupLow, markupHigh })) {
    if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name} must be greater than zero`);
  }
  if (markupHigh < markupLow) throw new RangeError("markupHigh must be greater than or equal to markupLow");
  if (ericWholesale >= shelfPrice) throw new RangeError("ericWholesale must be lower than shelfPrice");

  const lowCost = money(shelfPrice / markupHigh);
  const highCost = money(shelfPrice / markupLow);
  const lowStoreMargin = money(shelfPrice - highCost);
  const highStoreMargin = money(shelfPrice - lowCost);
  const ericMargin = money(shelfPrice - ericWholesale);
  return {
    storeCostRange: [lowCost, highCost],
    storeMargin: {
      dollarsPerPair: [lowStoreMargin, highStoreMargin],
      percent: [percentage(lowStoreMargin, shelfPrice), percentage(highStoreMargin, shelfPrice)]
    },
    ericLineMargin: {
      dollarsPerPair: [ericMargin, ericMargin],
      percent: [percentage(ericMargin, shelfPrice), percentage(ericMargin, shelfPrice)]
    }
  };
}

const percentage = (value: number, total: number): number => Math.round((value / total) * 100);
const money = (value: number): number => Math.round(value * 100) / 100;
