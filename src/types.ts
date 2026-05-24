export type BrushMode = "keep" | "erase";
export type ModelSize = "small" | "medium";

export interface VideoJob {
  id: string;
  file: File;
  fileName: string;
  fileSize: number;
  mimeType: string;
  objectUrl: string;
  duration: number;
  sourceWidth: number;
  sourceHeight: number;
  outputWidth: number;
  outputHeight: number;
  maxDuration: number;
  frameCount: number;
  exportFps: number;
  warnings: string[];
}

export interface SegmentationSettings {
  threshold: number;
  feather: number;
  smoothing: number;
  brushSize: number;
  brushMode: BrushMode;
  exportFps: number;
  maxDurationSeconds: number;
  maxOutputWidth: number;
  maxOutputHeight: number;
  model: ModelSize;
}

export interface NormalizedPoint {
  x: number;
  y: number;
}

export interface MaskStroke {
  id: string;
  mode: BrushMode;
  radius: number;
  points: NormalizedPoint[];
}

export interface MaskCorrection {
  frameIndex: number;
  width: number;
  height: number;
  strokes: MaskStroke[];
}

export interface ProcessedFrame {
  frameIndex: number;
  time: number;
  width: number;
  height: number;
  source: ImageData;
  rawAlpha: Uint8ClampedArray;
  finalAlpha: Uint8ClampedArray;
}

export interface ExportResult {
  blob: Blob;
  url: string;
  mimeType: "video/webm";
  width: number;
  height: number;
  duration: number;
  frames: number;
  fps: number;
}

export interface ProgressState {
  label: string;
  value: number;
  detail?: string;
}
