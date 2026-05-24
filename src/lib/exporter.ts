import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoaded = false;

export interface EncodeOptions {
  fps: number;
  width: number;
  height: number;
  onProgress?: (label: string, value: number, detail?: string) => void;
}

export async function encodeWebmAlpha(frames: Blob[], options: EncodeOptions) {
  if (frames.length === 0) {
    throw new Error("Không có frame để export.");
  }

  const ffmpeg = await loadFfmpeg(options.onProgress);
  const frameNames: string[] = [];

  options.onProgress?.("Đang nạp frame vào encoder", 0);
  for (let index = 0; index < frames.length; index += 1) {
    const name = `frame_${index.toString().padStart(5, "0")}.png`;
    frameNames.push(name);
    await ffmpeg.writeFile(name, await fetchFile(frames[index]));
    options.onProgress?.(
      "Đang nạp frame vào encoder",
      (index + 1) / frames.length,
      `${index + 1}/${frames.length}`
    );
  }

  const outputName = "output_alpha.webm";
  options.onProgress?.("Đang encode WebM alpha", 0.05);
  await ffmpeg.exec([
    "-framerate",
    String(options.fps),
    "-i",
    "frame_%05d.png",
    "-c:v",
    "libvpx-vp9",
    "-pix_fmt",
    "yuva420p",
    "-auto-alt-ref",
    "0",
    "-b:v",
    "0",
    "-crf",
    "30",
    outputName
  ]);

  const data = await ffmpeg.readFile(outputName);
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
  const blob = new Blob([bytes], { type: "video/webm" });

  await cleanup(ffmpeg, frameNames.concat(outputName));
  options.onProgress?.("Hoàn tất export", 1);

  return blob;
}

async function loadFfmpeg(onProgress?: EncodeOptions["onProgress"]) {
  if (!ffmpegInstance) {
    ffmpegInstance = new FFmpeg();
    ffmpegInstance.on("log", ({ message }) => {
      if (message) onProgress?.("FFmpeg", 0, message);
    });
    ffmpegInstance.on("progress", ({ progress }) => {
      if (Number.isFinite(progress)) {
        onProgress?.("Đang encode WebM alpha", Math.max(0, Math.min(1, progress)));
      }
    });
  }

  if (!ffmpegLoaded) {
    onProgress?.("Đang tải FFmpeg core", 0);
    const baseUrl = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm";
    await ffmpegInstance.load({
      coreURL: await toBlobURL(`${baseUrl}/ffmpeg-core.js`, "text/javascript"),
      wasmURL: await toBlobURL(`${baseUrl}/ffmpeg-core.wasm`, "application/wasm")
    });
    ffmpegLoaded = true;
    onProgress?.("Đã tải FFmpeg core", 1);
  }

  return ffmpegInstance;
}

async function cleanup(ffmpeg: FFmpeg, files: string[]) {
  await Promise.allSettled(files.map((file) => ffmpeg.deleteFile(file)));
}
