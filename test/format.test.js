import { test } from "node:test";
import assert from "node:assert/strict";
import { formatLength, describeFraction } from "../src/format.js";

test("fractional feet and inches", () => {
  assert.equal(formatLength(4.276, "ft", { style: "fraction" }), "4′ 3-5/16″");
  assert.equal(formatLength(0.5, "ft", { style: "fraction" }), "6″");
  assert.equal(formatLength(2.9999, "ft", { style: "fraction" }), "3′ 0″");
  assert.equal(formatLength(3.3125, "in", { style: "fraction" }), "3-5/16″");
  assert.equal(formatLength(1.25, "m", { style: "fraction" }), "1.2500 m");
});

test("sphere fractions read as builders say them", () => {
  assert.equal(describeFraction(0.5), "1/2");
  assert.equal(describeFraction(0.375), "3/8");
  assert.equal(describeFraction(0.5938), "≈5/8 (0.594)");
  assert.equal(describeFraction(0.4062), "≈3/8 (0.406)");
  assert.equal(describeFraction(0.7), "0.700");
});
