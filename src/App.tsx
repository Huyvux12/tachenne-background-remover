import {
  Brush,
  Download,
  Eraser,
  FileVideo,
  Gauge,
  RotateCcw,
  Scissors,
  Upload,
  X
} from "lucide-react";
import {
  type ChangeEvent,
  type Dispatch,
  type PointerEvent,
  type SetStateAction,
  useEffect,
  useRef,
  useState
} from "react";
import type {
  BrushMode,
  ExportResult,
  MaskCorrection,
  MaskStroke,
  ProgressState,
  SegmentationSettings,
  VideoJob
} from "./types";
import { encodeWebmAlpha } from "./lib/exporter";
import { canvasToBlob, drawSourceFrameToCanvas, processFrame, redrawProcessedFrame } from "./lib/processor";
import {
  buildFrameTimes,
  createVideoJob,
  formatBytes,
  formatDuration,
  frameIndexFromTime,
  seekVideo,
  validateVideo,
  waitForVideoMetadata
} from "./lib/video";

const DEFAULT_SETTINGS: SegmentationSettings = {
  threshold: 28,
  feather: 18,
  smoothing: 0.22,
  brushSize: 28,
  brushMode: "keep",
  exportFps: 24,
  maxDurationSeconds: 60,
  maxOutputWidth: 1280,
  maxOutputHeight: 720,
  model: "small"
};

export default function App() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement>(null);
  const matteCanvasRef = useRef<HTMLCanvasElement>(null);
  const outputCanvasRef = useRef<HTMLCanvasElement>(null);
  const activeStrokeRef = useRef<string | null>(null);
  const cancelExportRef = useRef(false);

  const [job, setJob] = useState<VideoJob | null>(null);
  const [settings, setSettings] = useState<SegmentationSettings>(DEFAULT_SETTINGS);
  const [timelineTime, setTimelineTime] = useState(0);
  const [currentFrame, setCurrentFrame] = useState<Awaited<ReturnType<typeof processFrame>> | null>(
    null
  );
  const [corrections, setCorrections] = useState<Record<number, MaskCorrection>>({});
  const [progress, setProgress] = useState<ProgressState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportResult, setExportResult] = useState<ExportResult | null>(null);

  const currentFrameIndex = frameIndexFromTime(timelineTime, settings.exportFps);
  const currentCorrection = corrections[currentFrameIndex];
  const canProcess = Boolean(job && !isProcessing && !isExporting);

  useEffect(() => {
    const objectUrl = job?.objectUrl;
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [job?.objectUrl]);

  useEffect(() => {
    const url = exportResult?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [exportResult?.url]);

  useEffect(() => {
    if (!currentFrame || !outputCanvasRef.current) return;
    const refreshed = redrawProcessedFrame(
      currentFrame,
      outputCanvasRef.current,
      effectiveSettings(settings, job),
      corrections[currentFrame.frameIndex]
    );
    setCurrentFrame(refreshed);
  }, [
    corrections,
    currentFrame?.frameIndex,
    settings.feather,
    settings.threshold,
    settings.maxOutputHeight,
    settings.maxOutputWidth,
    job?.outputHeight,
    job?.outputWidth
  ]);

  const handleFileInput = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !videoRef.current) return;

    setError(null);
    setExportResult((previous) => {
      if (previous?.url) URL.revokeObjectURL(previous.url);
      return null;
    });
    setCurrentFrame(null);
    setCorrections({});
    setTimelineTime(0);
    setProgress({ label: "Đang đọc MP4", value: 0 });

    const objectUrl = URL.createObjectURL(file);
    if (job?.objectUrl) URL.revokeObjectURL(job.objectUrl);

    try {
      const video = videoRef.current;
      video.pause();
      video.removeAttribute("src");
      video.load();
      video.src = objectUrl;
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      await waitForVideoMetadata(video);

      const metadata = {
        duration: video.duration,
        width: video.videoWidth,
        height: video.videoHeight,
        mimeType: file.type,
        fileName: file.name
      };
      const validation = validateVideo(metadata);
      if (validation.errors.length > 0) {
        URL.revokeObjectURL(objectUrl);
        setJob(null);
        setError(validation.errors.join(" "));
        setProgress(null);
        return;
      }

      const nextJob = createVideoJob(file, objectUrl, metadata);
      setJob(nextJob);
      setSettings((value) => ({
        ...value,
        maxOutputWidth: nextJob.outputWidth,
        maxOutputHeight: nextJob.outputHeight
      }));
      await seekVideo(video, 0);
      if (sourceCanvasRef.current) {
        drawSourceFrameToCanvas(video, sourceCanvasRef.current, nextJob.outputWidth, nextJob.outputHeight);
      }
      if (outputCanvasRef.current) {
        outputCanvasRef.current.width = nextJob.outputWidth;
        outputCanvasRef.current.height = nextJob.outputHeight;
      }
      setProgress(null);
    } catch (caught) {
      URL.revokeObjectURL(objectUrl);
      setJob(null);
      setProgress(null);
      setError(errorMessage(caught));
    }
  };

  const handlePreviewFrame = async () => {
    if (
      !job ||
      !videoRef.current ||
      !sourceCanvasRef.current ||
      !matteCanvasRef.current ||
      !outputCanvasRef.current
    ) {
      return;
    }

    setError(null);
    setIsProcessing(true);
    setProgress({ label: "Đang tách frame", value: 0.1 });

    try {
      const frame = await processFrame({
        video: videoRef.current,
        sourceCanvas: sourceCanvasRef.current,
        matteCanvas: matteCanvasRef.current,
        outputCanvas: outputCanvasRef.current,
        time: timelineTime,
        frameIndex: currentFrameIndex,
        settings: effectiveSettings(settings, job),
        correction: corrections[currentFrameIndex],
        onStatus: (detail) => setProgress({ label: "Đang tách frame", value: 0.5, detail })
      });
      setCurrentFrame(frame);
      setProgress({ label: "Frame đã sẵn sàng", value: 1 });
      setTimeout(() => setProgress(null), 700);
    } catch (caught) {
      setError(errorMessage(caught));
      setProgress(null);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleTimelineChange = async (value: number) => {
    if (!job || !videoRef.current || !sourceCanvasRef.current) return;

    const nextTime = Math.min(value, job.maxDuration);
    setTimelineTime(nextTime);
    setCurrentFrame(null);
    try {
      await seekVideo(videoRef.current, nextTime);
      drawSourceFrameToCanvas(
        videoRef.current,
        sourceCanvasRef.current,
        job.outputWidth,
        job.outputHeight
      );
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!currentFrame || !outputCanvasRef.current) return;
    const point = pointerToPoint(event, outputCanvasRef.current);
    const stroke: MaskStroke = {
      id: crypto.randomUUID(),
      mode: settings.brushMode,
      radius: settings.brushSize,
      points: [point]
    };
    activeStrokeRef.current = stroke.id;
    event.currentTarget.setPointerCapture(event.pointerId);
    setCorrections((value) => addStroke(value, currentFrame.frameIndex, currentFrame.width, currentFrame.height, stroke));
  };

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!currentFrame || !outputCanvasRef.current || !activeStrokeRef.current) return;
    const point = pointerToPoint(event, outputCanvasRef.current);
    const strokeId = activeStrokeRef.current;
    setCorrections((value) => appendPoint(value, currentFrame.frameIndex, strokeId, point));
  };

  const handlePointerEnd = (event: PointerEvent<HTMLCanvasElement>) => {
    activeStrokeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const resetCurrentCorrection = () => {
    if (!currentFrame) return;
    setCorrections((value) => {
      const next = { ...value };
      delete next[currentFrame.frameIndex];
      return next;
    });
  };

  const handleExport = async () => {
    if (
      !job ||
      !videoRef.current ||
      !sourceCanvasRef.current ||
      !matteCanvasRef.current ||
      !outputCanvasRef.current
    ) {
      return;
    }

    setError(null);
    setExportResult((previous) => {
      if (previous?.url) URL.revokeObjectURL(previous.url);
      return null;
    });
    setIsExporting(true);
    cancelExportRef.current = false;

    try {
      const times = buildFrameTimes(job.duration, settings.exportFps, settings.maxDurationSeconds);
      const frameBlobs: Blob[] = [];
      let previousAlpha: Uint8ClampedArray | null = null;

      for (let index = 0; index < times.length; index += 1) {
        if (cancelExportRef.current) throw new Error("Đã hủy export.");
        const frameIndex = index;
        setProgress({
          label: "Đang xử lý frame",
          value: index / times.length,
          detail: `${index + 1}/${times.length}`
        });
        const frame = await processFrame({
          video: videoRef.current,
          sourceCanvas: sourceCanvasRef.current,
          matteCanvas: matteCanvasRef.current,
          outputCanvas: outputCanvasRef.current,
          time: times[index],
          frameIndex,
          settings: effectiveSettings(settings, job),
          previousAlpha,
          correction: corrections[frameIndex],
          onStatus: (detail) =>
            setProgress({
              label: "Đang xử lý frame",
              value: index / times.length,
              detail
            })
        });

        previousAlpha = frame.finalAlpha;
        frameBlobs.push(await canvasToBlob(outputCanvasRef.current, "image/png"));
        setCurrentFrame(frame);
        await waitForPaint();
      }

      const blob = await encodeWebmAlpha(frameBlobs, {
        fps: settings.exportFps,
        width: job.outputWidth,
        height: job.outputHeight,
        onProgress: (label, value, detail) => setProgress({ label, value, detail })
      });
      const url = URL.createObjectURL(blob);
      setExportResult({
        blob,
        url,
        mimeType: "video/webm",
        width: job.outputWidth,
        height: job.outputHeight,
        duration: times.length / settings.exportFps,
        frames: times.length,
        fps: settings.exportFps
      });
      setProgress({ label: "Export xong", value: 1 });
      setTimeout(() => setProgress(null), 1000);
    } catch (caught) {
      setError(errorMessage(caught));
      setProgress(null);
    } finally {
      setIsExporting(false);
      cancelExportRef.current = false;
    }
  };

  return (
    <main className="app-shell">
      <video ref={videoRef} className="hidden-video" muted playsInline />
      <canvas ref={matteCanvasRef} className="hidden-canvas" />

      <header className="topbar">
        <div>
          <p className="eyebrow">Tachenne</p>
          <h1>MP4 Background Remover</h1>
        </div>
        <div className="topbar-actions">
          <label className="button primary">
            <Upload aria-hidden="true" size={18} />
            <span>Upload MP4</span>
            <input accept="video/mp4" type="file" onChange={handleFileInput} />
          </label>
          <button className="button" disabled={!canProcess} onClick={handlePreviewFrame}>
            <Scissors aria-hidden="true" size={18} />
            <span>{isProcessing ? "Đang tách" : "Tách frame"}</span>
          </button>
          <button className="button success" disabled={!canProcess} onClick={handleExport}>
            <Download aria-hidden="true" size={18} />
            <span>{isExporting ? "Đang export" : "Export WebM"}</span>
          </button>
          {isExporting ? (
            <button className="icon-button danger" aria-label="Hủy export" title="Hủy export" onClick={() => (cancelExportRef.current = true)}>
              <X aria-hidden="true" size={18} />
            </button>
          ) : null}
        </div>
      </header>

      <section className="workspace">
        <aside className="side-panel">
          <section className="tool-group upload-zone">
            <FileVideo aria-hidden="true" size={22} />
            {job ? (
              <div className="file-meta">
                <strong>{job.fileName}</strong>
                <span>
                  {job.sourceWidth}x{job.sourceHeight} · {formatDuration(job.duration)} ·{" "}
                  {formatBytes(job.fileSize)}
                </span>
                <span>
                  Output {job.outputWidth}x{job.outputHeight} · {settings.exportFps} fps
                </span>
              </div>
            ) : (
              <div className="file-meta">
                <strong>Chưa chọn video</strong>
                <span>MP4 ngắn, tối đa đoạn đầu 60 giây</span>
              </div>
            )}
          </section>

          <section className="tool-group">
            <div className="group-title">
              <Gauge aria-hidden="true" size={17} />
              <span>Timeline</span>
            </div>
            <input
              className="range"
              disabled={!job || isExporting}
              max={job?.maxDuration ?? 0}
              min={0}
              step={0.04}
              type="range"
              value={timelineTime}
              onChange={(event) => void handleTimelineChange(Number(event.target.value))}
            />
            <div className="range-row">
              <span>{formatDuration(timelineTime)}</span>
              <span>Frame {currentFrameIndex}</span>
            </div>
          </section>

          <section className="tool-group">
            <div className="group-title">
              <Scissors aria-hidden="true" size={17} />
              <span>Mask</span>
            </div>
            <Slider
              label="Threshold"
              max={180}
              min={0}
              value={settings.threshold}
              onChange={(threshold) => setSettings((value) => ({ ...value, threshold }))}
            />
            <Slider
              label="Feather"
              max={48}
              min={0}
              value={settings.feather}
              onChange={(feather) => setSettings((value) => ({ ...value, feather }))}
            />
            <Slider
              label="Smoothing"
              max={90}
              min={0}
              value={Math.round(settings.smoothing * 100)}
              onChange={(smoothing) => setSettings((value) => ({ ...value, smoothing: smoothing / 100 }))}
            />
            <label className="field">
              <span>Model</span>
              <select
                value={settings.model}
                onChange={(event) =>
                  setSettings((value) => ({ ...value, model: event.target.value as "small" | "medium" }))
                }
              >
                <option value="small">Small</option>
                <option value="medium">Medium</option>
              </select>
            </label>
          </section>

          <section className="tool-group">
            <div className="group-title">
              <Brush aria-hidden="true" size={17} />
              <span>Brush</span>
            </div>
            <div className="segmented">
              <button
                className={settings.brushMode === "keep" ? "active" : ""}
                disabled={!currentFrame}
                onClick={() => setBrushMode(setSettings, "keep")}
                title="Giữ vùng"
              >
                <Brush aria-hidden="true" size={16} />
                Giữ
              </button>
              <button
                className={settings.brushMode === "erase" ? "active" : ""}
                disabled={!currentFrame}
                onClick={() => setBrushMode(setSettings, "erase")}
                title="Xóa vùng"
              >
                <Eraser aria-hidden="true" size={16} />
                Xóa
              </button>
            </div>
            <Slider
              disabled={!currentFrame}
              label="Size"
              max={96}
              min={4}
              value={settings.brushSize}
              onChange={(brushSize) => setSettings((value) => ({ ...value, brushSize }))}
            />
            <button className="button subtle full" disabled={!currentCorrection} onClick={resetCurrentCorrection}>
              <RotateCcw aria-hidden="true" size={17} />
              <span>Reset frame mask</span>
            </button>
          </section>

          <section className="tool-group">
            <div className="group-title">
              <Download aria-hidden="true" size={17} />
              <span>Export</span>
            </div>
            <Slider
              disabled={!job || isExporting}
              label="FPS"
              max={30}
              min={8}
              value={settings.exportFps}
              onChange={(exportFps) => setSettings((value) => ({ ...value, exportFps }))}
            />
            {exportResult ? (
              <a className="download-link" download="tachenne-alpha.webm" href={exportResult.url}>
                <Download aria-hidden="true" size={17} />
                Tải WebM alpha
              </a>
            ) : null}
          </section>
        </aside>

        <section className="preview-area">
          <div className="preview-grid">
            <figure className="preview-pane">
              <figcaption>Gốc</figcaption>
              <div className="canvas-wrap">
                <canvas ref={sourceCanvasRef} />
              </div>
            </figure>
            <figure className="preview-pane">
              <figcaption>Kết quả</figcaption>
              <div className="canvas-wrap checkerboard">
                <canvas
                  ref={outputCanvasRef}
                  className={currentFrame ? "editable" : ""}
                  onPointerCancel={handlePointerEnd}
                  onPointerDown={handlePointerDown}
                  onPointerLeave={handlePointerEnd}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerEnd}
                />
              </div>
            </figure>
          </div>

          {progress ? (
            <div className="progress-panel">
              <div>
                <strong>{progress.label}</strong>
                {progress.detail ? <span>{progress.detail}</span> : null}
              </div>
              <progress max={1} value={progress.value} />
            </div>
          ) : null}

          {error ? <div className="message error">{error}</div> : null}
          {job?.warnings.map((warning) => (
            <div className="message warning" key={warning}>
              {warning}
            </div>
          ))}
          <div className="message note">
            WebM alpha hoạt động tốt nhất trong Chrome/Edge/OBS. Brush chỉ áp dụng cho frame đang chọn.
          </div>
        </section>
      </section>
    </main>
  );
}

function Slider({
  disabled,
  label,
  max,
  min,
  value,
  onChange
}: {
  disabled?: boolean;
  label: string;
  max: number;
  min: number;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="slider">
      <span>
        {label}
        <strong>{value}</strong>
      </span>
      <input
        className="range"
        disabled={disabled}
        max={max}
        min={min}
        type="range"
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

function effectiveSettings(settings: SegmentationSettings, job: VideoJob | null): SegmentationSettings {
  if (!job) return settings;
  return {
    ...settings,
    maxOutputWidth: job.outputWidth,
    maxOutputHeight: job.outputHeight
  };
}

function setBrushMode(
  setSettings: Dispatch<SetStateAction<SegmentationSettings>>,
  brushMode: BrushMode
) {
  setSettings((value) => ({ ...value, brushMode }));
}

function addStroke(
  corrections: Record<number, MaskCorrection>,
  frameIndex: number,
  width: number,
  height: number,
  stroke: MaskStroke
) {
  const existing = corrections[frameIndex] ?? { frameIndex, width, height, strokes: [] };
  return {
    ...corrections,
    [frameIndex]: {
      ...existing,
      width,
      height,
      strokes: [...existing.strokes, stroke]
    }
  };
}

function appendPoint(
  corrections: Record<number, MaskCorrection>,
  frameIndex: number,
  strokeId: string,
  point: { x: number; y: number }
) {
  const correction = corrections[frameIndex];
  if (!correction) return corrections;

  return {
    ...corrections,
    [frameIndex]: {
      ...correction,
      strokes: correction.strokes.map((stroke) =>
        stroke.id === strokeId ? { ...stroke, points: [...stroke.points, point] } : stroke
      )
    }
  };
}

function pointerToPoint(event: PointerEvent<HTMLCanvasElement>, canvas: HTMLCanvasElement) {
  const rect = canvas.getBoundingClientRect();
  const x = (event.clientX - rect.left) / Math.max(1, rect.width);
  const y = (event.clientY - rect.top) / Math.max(1, rect.height);
  return {
    x: Math.min(Math.max(x, 0), 1),
    y: Math.min(Math.max(y, 0), 1)
  };
}

function waitForPaint() {
  return new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
}

function errorMessage(caught: unknown) {
  if (caught instanceof Error) return caught.message;
  return "Đã xảy ra lỗi không xác định.";
}
