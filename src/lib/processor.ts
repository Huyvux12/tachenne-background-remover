import { removeBackground, type Config } from "@imgly/background-removal";
import type { MaskCorrection, ProcessedFrame, SegmentationSettings } from "../types";
import { applyCorrections, applyThreshold, blendMasks, composeFrame, extractAlpha } from "./mask";
import { seekVideo } from "./video";

export interface ProcessFrameInput {
  video: HTMLVideoElement;
  sourceCanvas: HTMLCanvasElement;
  matteCanvas: HTMLCanvasElement;
  outputCanvas: HTMLCanvasElement;
  time: number;
  frameIndex: number;
  settings: SegmentationSettings;
  previousAlpha?: Uint8ClampedArray | null;
  correction?: MaskCorrection;
  onStatus?: (detail: string) => void;
}

export async function processFrame(input: ProcessFrameInput): Promise<ProcessedFrame> {
  const { sourceCanvas, matteCanvas, outputCanvas, settings } = input;
  const sourceContext = get2d(sourceCanvas);
  const matteContext = get2d(matteCanvas);
  const outputContext = get2d(outputCanvas);

  resizeCanvas(sourceCanvas, settings.maxOutputWidth, settings.maxOutputHeight);
  resizeCanvas(matteCanvas, settings.maxOutputWidth, settings.maxOutputHeight);
  resizeCanvas(outputCanvas, settings.maxOutputWidth, settings.maxOutputHeight);

  await seekVideo(input.video, input.time);
  sourceContext.clearRect(0, 0, sourceCanvas.width, sourceCanvas.height);
  sourceContext.drawImage(input.video, 0, 0, sourceCanvas.width, sourceCanvas.height);
  const source = sourceContext.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
  const sourceBlob = await canvasToBlob(sourceCanvas, "image/png");

  input.onStatus?.("Đang chạy model xóa nền");
  const removalConfig: Config = {
    model: settings.model === "small" ? "isnet_quint8" : "isnet_fp16",
    output: { format: "image/png" },
    progress: (key, current, total) => {
      if (total > 0) {
        input.onStatus?.(`${key}: ${Math.round((current / total) * 100)}%`);
      }
    }
  };

  const transparentBlob = await removeBackground(sourceBlob, removalConfig);
  const transparentBitmap = await createImageBitmap(transparentBlob);

  matteContext.clearRect(0, 0, matteCanvas.width, matteCanvas.height);
  matteContext.drawImage(transparentBitmap, 0, 0, matteCanvas.width, matteCanvas.height);
  transparentBitmap.close();

  const matte = matteContext.getImageData(0, 0, matteCanvas.width, matteCanvas.height);
  const rawAlpha = extractAlpha(matte);
  const thresholded = applyThreshold(rawAlpha, settings.threshold, settings.feather);
  const smoothed = blendMasks(thresholded, input.previousAlpha ?? null, settings.smoothing);
  const finalAlpha = applyCorrections(
    smoothed,
    sourceCanvas.width,
    sourceCanvas.height,
    input.correction
  );
  const composed = composeFrame(source, finalAlpha);

  outputContext.clearRect(0, 0, outputCanvas.width, outputCanvas.height);
  outputContext.putImageData(composed, 0, 0);

  return {
    frameIndex: input.frameIndex,
    time: input.time,
    width: sourceCanvas.width,
    height: sourceCanvas.height,
    source,
    rawAlpha,
    finalAlpha
  };
}

export function redrawProcessedFrame(
  frame: ProcessedFrame,
  outputCanvas: HTMLCanvasElement,
  settings: SegmentationSettings,
  correction?: MaskCorrection
) {
  resizeCanvas(outputCanvas, frame.width, frame.height);
  const outputContext = get2d(outputCanvas);
  const thresholded = applyThreshold(frame.rawAlpha, settings.threshold, settings.feather);
  const finalAlpha = applyCorrections(thresholded, frame.width, frame.height, correction);
  const composed = composeFrame(frame.source, finalAlpha);

  outputContext.clearRect(0, 0, frame.width, frame.height);
  outputContext.putImageData(composed, 0, 0);

  return { ...frame, finalAlpha };
}

export async function canvasToBlob(canvas: HTMLCanvasElement, type: "image/png" | "image/webp") {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type));
  if (!blob) throw new Error("Không thể xuất frame từ canvas.");
  return blob;
}

export function drawSourceFrameToCanvas(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  width: number,
  height: number
) {
  resizeCanvas(canvas, width, height);
  const context = get2d(canvas);
  context.clearRect(0, 0, width, height);
  context.drawImage(video, 0, 0, width, height);
}

function resizeCanvas(canvas: HTMLCanvasElement, width: number, height: number) {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
}

function get2d(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Trình duyệt không hỗ trợ canvas 2D.");
  return context;
}
