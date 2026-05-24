import { describe, expect, it } from "vitest";
import {
  buildFrameTimes,
  computeOutputSize,
  frameIndexFromTime,
  validateVideo
} from "./video";

describe("video helpers", () => {
  it("scales to the 1280x720 processing box", () => {
    expect(computeOutputSize(3840, 2160)).toMatchObject({ width: 1280, height: 720 });
    expect(computeOutputSize(640, 360)).toMatchObject({ width: 640, height: 360 });
  });

  it("builds bounded frame times", () => {
    const times = buildFrameTimes(2, 4, 1);
    expect(times).toEqual([0, 0.25, 0.5, 0.75]);
  });

  it("validates mp4 and duration limits", () => {
    const result = validateVideo({
      duration: 61,
      width: 1920,
      height: 1080,
      mimeType: "video/mp4",
      fileName: "clip.mp4"
    });
    expect(result.errors).toEqual([]);
    expect(result.warnings.length).toBe(2);
  });

  it("maps timeline seconds to export frame index", () => {
    expect(frameIndexFromTime(1.49, 24)).toBe(36);
  });
});
