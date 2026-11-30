import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { atMostTwoDecimals } from "../server/src/validators/_helpers.js";
import { updatePlaySessionSchema } from "../server/src/validators/open-play.validator.js";

// BUG-028: "at most 2 decimals" must accept every peso-and-centavo amount — an exact
// floating-point comparison refused 1 in 8 of them (149.95 * 100 = 14994.999999999998).
describe("money with at most 2 decimals (BUG-028)", () => {
  it("accepts every amount from 0.00 to 9,999.99", () => {
    let refused = 0;
    for (let cents = 0; cents < 1_000_000; cents += 1) {
      if (!atMostTwoDecimals(cents / 100)) refused += 1;
    }
    assert.equal(refused, 0);
  });

  it("accepts the prices that used to be refused, and refuses a third decimal", () => {
    for (const ok of [0.07, 1.1, 1.15, 19.99, 149.95, 150, 99999.99]) assert.ok(atMostTwoDecimals(ok), String(ok));
    for (const bad of [1.005, 0.001, 19.999]) assert.ok(!atMostTwoDecimals(bad), String(bad));
  });

  it("lets a validator take a fee like 149.95", () => {
    const shape = updatePlaySessionSchema.shape ?? updatePlaySessionSchema._def?.schema?.shape;
    const fee = shape?.pricePerHead;
    assert.ok(fee, "pricePerHead field found");
    assert.equal(fee.safeParse(149.95).success, true);
    assert.equal(fee.safeParse(1.005).success, false);
  });
});
