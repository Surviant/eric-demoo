import test from "node:test";
import assert from "node:assert/strict";
import { calculateMargin } from "./index.js";

test("matches the official $150 margin example", () => {
  assert.deepEqual(calculateMargin({ shelfPrice: 150, ericWholesale: 55 }), {
    storeCostRange: [60, 75],
    storeMargin: { dollarsPerPair: [75, 90], percent: [50, 60] },
    ericLineMargin: { dollarsPerPair: [95, 95], percent: [63, 63] }
  });
});

test("rejects invalid commercial inputs", () => {
  assert.throws(() => calculateMargin({ shelfPrice: 100, ericWholesale: 100 }), /lower than/);
  assert.throws(() => calculateMargin({ shelfPrice: 0, ericWholesale: 55 }), /greater than zero/);
});
