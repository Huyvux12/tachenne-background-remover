import type { VideoJob } from "../types";

export const MAX_DURATION_SECONDS = 60;
export const MAX_OUTPUT_WIDTH = 1280;
export const MAX_OUTPUT_HEIGHT = 720;
export const DEFAULT_EXPORT_FPS = 24;

export interface VideoMetadata {
  duration: number;
  width: number;
  height: number;
  mimeType: string;
  fileName: string;
}

export interface ValidationResult {
  errors: string[];
  warnings: string[];
}

export function computeOutputSize(
  sourceWidth: number,
  sourceHeight: number,
  maxWidth = MAX_OUTPUT_WIDTH,
  maxHeight = MAX_OUTPUT_HEIGHT
) {
  if (sourceWidth <= 0 || sourceHeight <= 0) {
    return { width: 0, height: 0, scale: 1 };
  }

  const scale = Math.min(1, maxWidth / sourceWidth, maxHeight / sourceHeight);
  return {
    width: Math.max(1, Math.round(sourceWidth * scale)),
    height: Math.max(1, Math.round(sourceHeight * scale)),
    scale
  };
}

export function validateVideo(metadata: VideoMetadata): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const isMp4 =
    metadata.mimeType === "video/mp4" || metadata.fileName.toLowerCase().endsWith(".mp4");

  if (!isMp4) {
    errors.push("Chỉ nhận MP4 cho bản v1.");
  }

  if (!Number.isFinite(metadata.duration) || metadata.duration <= 0) {
    errors.push("Không đọc được thời lượng video.");
  }

  if (metadata.width <= 0 || metadata.height <= 0) {
    errors.push("Không đọc được kích thước video.");
  }

  if (metadata.duration > MAX_DURATION_SECONDS) {
    warnings.push(`Video dài hơn ${MAX_DURATION_SECONDS}s; export sẽ chỉ xử lý đoạn đầu.`);
  }

  if (metadata.width > MAX_OUTPUT_WIDTH || metadata.height > MAX_OUTPUT_HEIGHT) {
    warnings.push("Video sẽ được scale xuống tối đa 1280x720 khi xử lý.");
  }

  return { errors, warnings };
}

export function buildFrameTimes(duration: number, fps: number, maxDuration = MAX_DURATION_SECONDS) {
  const safeDuration = Math.max(0, Math.min(duration, maxDuration));
  const safeFps = Math.max(1, Math.round(fps));
  const frameCount = Math.max(1, Math.floor(safeDuration * safeFps));
  const lastTime = Math.max(0, safeDuration - 0.001);

  return Array.from({ length: frameCount }, (_, index) => Math.min(index / safeFps, lastTime));
}

export function createVideoJob(file: File, objectUrl: string, metadata: VideoMetadata): VideoJob {
  const validation = validateVideo(metadata);
  const outputSize = computeOutputSize(metadata.width, metadata.height);
  const maxDuration = Math.min(metadata.duration, MAX_DURATION_SECONDS);
  const frameCount = buildFrameTimes(metadata.duration, DEFAULT_EXPORT_FPS, maxDuration).length;

  return {
    id: `${file.name}-${file.lastModified}-${file.size}`,
    file,
    fileName: file.name,
    fileSize: file.size,
    mimeType: file.type || metadata.mimeType,
    objectUrl,
    duration: metadata.duration,
    sourceWidth: metadata.width,
    sourceHeight: metadata.height,
    outputWidth: outputSize.width,
    outputHeight: outputSize.height,
    maxDuration,
    frameCount,
    exportFps: DEFAULT_EXPORT_FPS,
    warnings: validation.warnings
  };
}

export function frameIndexFromTime(time: number, fps: number) {
  return Math.max(0, Math.round(time * Math.max(1, fps)));
}

export function formatDuration(seconds: number) {
  if (!Number.isFinite(seconds)) return "0:00";
  const minutes = Math.floor(seconds / 60);
  const remaining = Math.floor(seconds % 60);
  return `${minutes}:${remaining.toString().padStart(2, "0")}`;
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export async function waitForVideoMetadata(video: HTMLVideoElement) {
  if (video.readyState >= 1 && video.videoWidth > 0) return;

  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener("loadedmetadata", onLoaded);
      video.removeEventListener("error", onError);
    };
    const onLoaded = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error("Không thể đọc metadata video."));
    };
    video.addEventListener("loadedmetadata", onLoaded, { once: true });
    video.addEventListener("error", onError, { once: true });
  });
}

export async function seekVideo(video: HTMLVideoElement, time: number) {
  const target = Math.min(Math.max(time, 0), Math.max(0, video.duration - 0.001));

  if (Math.abs(video.currentTime - target) < 0.01 && video.readyState >= 2) return;

  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
    };
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error("Không thể seek video."));
    };
    video.addEventListener("seeked", onSeeked, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.currentTime = target;
  });
}
