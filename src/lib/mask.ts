import type { MaskCorrection, MaskStroke } from "../types";

export function extractAlpha(imageData: ImageData) {
  const alpha = new Uint8ClampedArray(imageData.width * imageData.height);
  for (let pixel = 0, source = 3; pixel < alpha.length; pixel += 1, source += 4) {
    alpha[pixel] = imageData.data[source];
  }
  return alpha;
}

export function applyThreshold(alpha: Uint8ClampedArray, threshold: number, feather: number) {
  const output = new Uint8ClampedArray(alpha.length);
  const safeThreshold = clamp(threshold, 0, 255);
  const safeFeather = Math.max(0, feather);
  const lower = safeThreshold - safeFeather;
  const upper = safeThreshold + safeFeather;

  for (let index = 0; index < alpha.length; index += 1) {
    const value = alpha[index];
    if (safeFeather === 0) {
      output[index] = value >= safeThreshold ? 255 : 0;
    } else if (value <= lower) {
      output[index] = 0;
    } else if (value >= upper) {
      output[index] = 255;
    } else {
      const t = (value - lower) / Math.max(1, upper - lower);
      output[index] = Math.round(smoothstep(t) * 255);
    }
  }

  return output;
}

export function blendMasks(
  current: Uint8ClampedArray,
  previous: Uint8ClampedArray | null,
  smoothing: number
) {
  if (!previous || previous.length !== current.length || smoothing <= 0) {
    return new Uint8ClampedArray(current);
  }

  const amount = Math.min(Math.max(smoothing, 0), 0.95);
  const output = new Uint8ClampedArray(current.length);

  for (let index = 0; index < current.length; index += 1) {
    output[index] = Math.round(current[index] * (1 - amount) + previous[index] * amount);
  }

  return output;
}

export function applyCorrections(
  alpha: Uint8ClampedArray,
  width: number,
  height: number,
  correction?: MaskCorrection
) {
  const output = new Uint8ClampedArray(alpha);
  if (!correction || correction.strokes.length === 0) return output;

  for (const stroke of correction.strokes) {
    drawStroke(output, width, height, stroke);
  }

  return output;
}

export function composeFrame(source: ImageData, alpha: Uint8ClampedArray) {
  const composed = new ImageData(new Uint8ClampedArray(source.data), source.width, source.height);

  for (let pixel = 0, target = 3; pixel < alpha.length; pixel += 1, target += 4) {
    composed.data[target] = alpha[pixel] ?? 0;
  }

  return composed;
}

function drawStroke(mask: Uint8ClampedArray, width: number, height: number, stroke: MaskStroke) {
  if (stroke.points.length === 0) return;

  const value = stroke.mode === "keep" ? 255 : 0;
  const radius = Math.max(1, stroke.radius);

  for (let index = 0; index < stroke.points.length; index += 1) {
    const point = stroke.points[index];
    const x = point.x * width;
    const y = point.y * height;
    drawDisk(mask, width, height, x, y, radius, value);

    const previous = stroke.points[index - 1];
    if (!previous) continue;

    const px = previous.x * width;
    const py = previous.y * height;
    const distance = Math.hypot(x - px, y - py);
    const steps = Math.max(1, Math.ceil(distance / Math.max(1, radius * 0.4)));

    for (let step = 1; step < steps; step += 1) {
      const t = step / steps;
      drawDisk(mask, width, height, px + (x - px) * t, py + (y - py) * t, radius, value);
    }
  }
}

function drawDisk(
  mask: Uint8ClampedArray,
  width: number,
  height: number,
  centerX: number,
  centerY: number,
  radius: number,
  value: number
) {
  const minX = Math.max(0, Math.floor(centerX - radius));
  const maxX = Math.min(width - 1, Math.ceil(centerX + radius));
  const minY = Math.max(0, Math.floor(centerY - radius));
  const maxY = Math.min(height - 1, Math.ceil(centerY + radius));
  const radiusSquared = radius * radius;

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const dx = x - centerX;
      const dy = y - centerY;
      if (dx * dx + dy * dy <= radiusSquared) {
        mask[y * width + x] = value;
      }
    }
  }
}

function smoothstep(value: number) {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}
