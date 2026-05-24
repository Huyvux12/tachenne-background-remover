import { describe, expect, it } from "vitest";
import { applyCorrections, applyThreshold, blendMasks } from "./mask";
import type { MaskCorrection } from "../types";

describe("mask operations", () => {
  it("applies hard threshold", () => {
    const alpha = new Uint8ClampedArray([0, 64, 127, 128, 255]);
    expect(Array.from(applyThreshold(alpha, 128, 0))).toEqual([0, 0, 0, 255, 255]);
  });

  it("blends current and previous masks", () => {
    const current = new Uint8ClampedArray([100, 200]);
    const previous = new Uint8ClampedArray([200, 0]);
    expect(Array.from(blendMasks(current, previous, 0.5))).toEqual([150, 100]);
  });

  it("applies keep and erase correction strokes", () => {
    const alpha = new Uint8ClampedArray(25);
    const correction: MaskCorrection = {
      frameIndex: 0,
      width: 5,
      height: 5,
      strokes: [
        { id: "keep", mode: "keep", radius: 1, points: [{ x: 0.5, y: 0.5 }] },
        { id: "erase", mode: "erase", radius: 1, points: [{ x: 0, y: 0 }] }
      ]
    };
    const result = applyCorrections(alpha, 5, 5, correction);
    expect(result[2 * 5 + 2]).toBe(255);
    expect(result[0]).toBe(0);
  });
});
