import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Circle,
  Contrast,
  Move,
  RotateCcw,
  RotateCw,
  Square,
  Sun,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
  Check,
} from 'lucide-react';
import {
  applyBrightnessContrastToCanvas,
  blobToDataUrl,
  canvasToJpegBlob,
  encodeCanvasOptimized,
  loadImageElement,
} from '../utils/imageHelpers';

type AspectPresetKey = 'original' | '3:4' | '4:3' | '1:1' | '16:9';
type ToolMode = 'pan' | 'rect' | 'circle' | 'arrow';
const LAST_TOOL_STORAGE_KEY = 'factory_crop_last_tool_v1';

function readStoredToolMode(): ToolMode {
  try {
    const val = localStorage.getItem(LAST_TOOL_STORAGE_KEY);
    if (val === 'pan' || val === 'rect' || val === 'circle' || val === 'arrow') {
      return val;
    }
  } catch {
    // ignore storage errors
  }
  return 'pan';
}

interface AnnotationShape {
  id: string;
  type: 'rect' | 'circle' | 'arrow';
  x1: number; // normalized [0..1] relative to cropRect
  y1: number;
  x2: number;
  y2: number;
  strokeWidth: number;
}

export interface ImageCropResult {
  dataUrl: string;
  width: number;
  height: number;
  blob?: Blob;
}

interface ImageCropModalProps {
  isOpen: boolean;
  imageSrc: string;
  imageName?: string;
  onCancel: () => void;
  onConfirm: (result: ImageCropResult) => void;
}

const ASPECT_OPTIONS: { key: AspectPresetKey; label: string; ratio: number | null }[] = [
  { key: '3:4', label: '3:4 Dọc', ratio: 3 / 4 },
  { key: '4:3', label: '4:3 Ngang', ratio: 4 / 3 },
  { key: '1:1', label: '1:1 Vuông', ratio: 1 },
  { key: '16:9', label: '16:9 Rộng', ratio: 16 / 9 },
  { key: 'original', label: 'Tỉ lệ gốc', ratio: null },
];

const CANVAS_W = 680;
const CANVAS_H = 440;
const MAX_EXPORT_DIM = 1280;

function drawArrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  lineWidth: number,
) {
  const headLen = Math.max(12, lineWidth * 4);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const angle = Math.atan2(dy, dx);

  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(
    x2 - headLen * Math.cos(angle - Math.PI / 6),
    y2 - headLen * Math.sin(angle - Math.PI / 6),
  );
  ctx.moveTo(x2, y2);
  ctx.lineTo(
    x2 - headLen * Math.cos(angle + Math.PI / 6),
    y2 - headLen * Math.sin(angle + Math.PI / 6),
  );
  ctx.stroke();
}

function drawShape(
  ctx: CanvasRenderingContext2D,
  shape: Omit<AnnotationShape, 'id'>,
  rectX: number,
  rectY: number,
  rectW: number,
  rectH: number,
  scaleFactor = 1,
) {
  const x1 = rectX + shape.x1 * rectW;
  const y1 = rectY + shape.y1 * rectH;
  const x2 = rectX + shape.x2 * rectW;
  const y2 = rectY + shape.y2 * rectH;

  ctx.save();
  ctx.strokeStyle = '#DC2626';
  ctx.lineWidth = Math.max(2, shape.strokeWidth * scaleFactor);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (shape.type === 'rect') {
    ctx.strokeRect(
      Math.min(x1, x2),
      Math.min(y1, y2),
      Math.abs(x2 - x1),
      Math.abs(y2 - y1),
    );
  } else if (shape.type === 'circle') {
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const rx = Math.max(2, Math.abs(x2 - x1) / 2);
    const ry = Math.max(2, Math.abs(y2 - y1) / 2);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (shape.type === 'arrow') {
    drawArrow(ctx, x1, y1, x2, y2, ctx.lineWidth);
  }
  ctx.restore();
}

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  isOpen,
  imageSrc,
  imageName,
  onCancel,
  onConfirm,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [aspectKey, setAspectKey] = useState<AspectPresetKey>('3:4');
  const [toolMode, setToolModeState] = useState<ToolMode>(() => readStoredToolMode());
  const setToolMode = useCallback((next: ToolMode) => {
    setToolModeState(next);
    try {
      localStorage.setItem(LAST_TOOL_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);
  const [zoom, setZoom] = useState<number>(1);
  const [rotDeg, setRotDeg] = useState<number>(0);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [brightness, setBrightness] = useState<number>(100);
  const [contrast, setContrast] = useState<number>(100);
  const [strokeWidth, setStrokeWidth] = useState<number>(3);
  const [shapes, setShapes] = useState<AnnotationShape[]>([]);
  const [activeShape, setActiveShape] = useState<Omit<AnnotationShape, 'id'> | null>(null);

  const isInkSaverPresetActive = brightness === 120 && contrast === 126;
  const hasToneAdjustment = brightness !== 100 || contrast !== 100;

  const pointerStateRef = useRef<{
    isDragging: boolean;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    startNormX: number;
    startNormY: number;
  }>({
    isDragging: false,
    startClientX: 0,
    startClientY: 0,
    startPanX: 0,
    startPanY: 0,
    startNormX: 0,
    startNormY: 0,
  });

  useEffect(() => {
    if (!isOpen || !imageSrc) return;
    let cancelled = false;
    loadImageElement(imageSrc)
      .then((el) => {
        if (cancelled) return;
        setImgEl(el);
        // Pick default aspect close to image orientation
        const isLandscape = el.naturalWidth > el.naturalHeight * 1.05;
        setAspectKey(isLandscape ? '4:3' : '3:4');
        setZoom(1);
        setRotDeg(0);
        setPan({ x: 0, y: 0 });
        setBrightness(100);
        setContrast(100);
        setShapes([]);
        setActiveShape(null);
        setToolModeState(readStoredToolMode());
      })
      .catch(() => {
        if (!cancelled) setImgEl(null);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, imageSrc]);

  const rotatedNatural = useMemo(() => {
    if (!imgEl) return { w: 800, h: 600 };
    const swapped = rotDeg % 180 !== 0;
    return {
      w: swapped ? imgEl.naturalHeight : imgEl.naturalWidth,
      h: swapped ? imgEl.naturalWidth : imgEl.naturalHeight,
    };
  }, [imgEl, rotDeg]);

  const cropRect = useMemo(() => {
    const preset = ASPECT_OPTIONS.find((opt) => opt.key === aspectKey);
    const ratio = preset?.ratio ?? rotatedNatural.w / Math.max(1, rotatedNatural.h);
    const maxW = CANVAS_W - 64;
    const maxH = CANVAS_H - 48;

    let w = maxW;
    let h = w / ratio;
    if (h > maxH) {
      h = maxH;
      w = h * ratio;
    }

    return {
      x: Math.round((CANVAS_W - w) / 2),
      y: Math.round((CANVAS_H - h) / 2),
      w: Math.round(w),
      h: Math.round(h),
    };
  }, [aspectKey, rotatedNatural]);

  const scale = useMemo(() => {
    const baseScale = Math.max(
      cropRect.w / Math.max(1, rotatedNatural.w),
      cropRect.h / Math.max(1, rotatedNatural.h),
    );
    return baseScale * zoom;
  }, [cropRect, rotatedNatural, zoom]);

  const clampPan = useCallback(
    (nextX: number, nextY: number) => {
      const drawnW = rotatedNatural.w * scale;
      const drawnH = rotatedNatural.h * scale;
      const maxX = Math.max(0, (drawnW - cropRect.w) / 2);
      const maxY = Math.max(0, (drawnH - cropRect.h) / 2);
      return {
        x: Math.max(-maxX, Math.min(maxX, nextX)),
        y: Math.max(-maxY, Math.min(maxY, nextY)),
      };
    },
    [rotatedNatural, scale, cropRect],
  );

  // Re-clamp pan whenever zoom/aspect/rotation changes
  useEffect(() => {
    setPan((prev) => clampPan(prev.x, prev.y));
  }, [clampPan]);

  // Render preview canvas
  useEffect(() => {
    if (!isOpen || !imgEl) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== CANVAS_W * dpr || canvas.height !== CANVAS_H * dpr) {
      canvas.width = CANVAS_W * dpr;
      canvas.height = CANVAS_H * dpr;
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Dark neutral slate backdrop
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    const cx = cropRect.x + cropRect.w / 2 + pan.x;
    const cy = cropRect.y + cropRect.h / 2 + pan.y;

    // Draw dimmed full photo behind crop box
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.translate(cx, cy);
    ctx.rotate((rotDeg * Math.PI) / 180);
    ctx.drawImage(
      imgEl,
      (-imgEl.naturalWidth * scale) / 2,
      (-imgEl.naturalHeight * scale) / 2,
      imgEl.naturalWidth * scale,
      imgEl.naturalHeight * scale,
    );
    ctx.restore();

    // Draw crisp photo inside crop box (with brightness & contrast before annotations)
    ctx.save();
    ctx.beginPath();
    ctx.rect(cropRect.x, cropRect.y, cropRect.w, cropRect.h);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate((rotDeg * Math.PI) / 180);
    ctx.drawImage(
      imgEl,
      (-imgEl.naturalWidth * scale) / 2,
      (-imgEl.naturalHeight * scale) / 2,
      imgEl.naturalWidth * scale,
      imgEl.naturalHeight * scale,
    );
    ctx.restore();

    if (hasToneAdjustment) {
      applyBrightnessContrastToCanvas(
        ctx,
        cropRect.x * dpr,
        cropRect.y * dpr,
        cropRect.w * dpr,
        cropRect.h * dpr,
        brightness,
        contrast,
      );
    }

    // Rule-of-thirds guides
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 2; i += 1) {
      const gx = cropRect.x + (cropRect.w * i) / 3;
      ctx.beginPath();
      ctx.moveTo(gx, cropRect.y);
      ctx.lineTo(gx, cropRect.y + cropRect.h);
      ctx.stroke();

      const gy = cropRect.y + (cropRect.h * i) / 3;
      ctx.beginPath();
      ctx.moveTo(cropRect.x, gy);
      ctx.lineTo(cropRect.x + cropRect.w, gy);
      ctx.stroke();
    }
    ctx.restore();

    // Crop frame border
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cropRect.x, cropRect.y, cropRect.w, cropRect.h);

    // Draw saved shapes + active shape clipped to cropRect
    ctx.save();
    ctx.beginPath();
    ctx.rect(cropRect.x, cropRect.y, cropRect.w, cropRect.h);
    ctx.clip();
    for (const s of shapes) {
      drawShape(ctx, s, cropRect.x, cropRect.y, cropRect.w, cropRect.h, 1);
    }
    if (activeShape) {
      drawShape(ctx, activeShape, cropRect.x, cropRect.y, cropRect.w, cropRect.h, 1);
    }
    ctx.restore();

    ctx.restore();
  }, [isOpen, imgEl, cropRect, pan, rotDeg, scale, shapes, activeShape, brightness, contrast, hasToneAdjustment]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * CANVAS_W;
    const y = ((e.clientY - rect.top) / rect.height) * CANVAS_H;
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e);
    const normX = Math.max(0, Math.min(1, (pt.x - cropRect.x) / cropRect.w));
    const normY = Math.max(0, Math.min(1, (pt.y - cropRect.y) / cropRect.h));

    pointerStateRef.current = {
      isDragging: true,
      startClientX: pt.x,
      startClientY: pt.y,
      startPanX: pan.x,
      startPanY: pan.y,
      startNormX: normX,
      startNormY: normY,
    };

    if (toolMode !== 'pan') {
      setActiveShape({
        type: toolMode,
        x1: normX,
        y1: normY,
        x2: normX,
        y2: normY,
        strokeWidth,
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointerStateRef.current.isDragging) return;
    const pt = getCanvasPoint(e);

    if (toolMode === 'pan') {
      const dx = pt.x - pointerStateRef.current.startClientX;
      const dy = pt.y - pointerStateRef.current.startClientY;
      setPan(
        clampPan(
          pointerStateRef.current.startPanX + dx,
          pointerStateRef.current.startPanY + dy,
        ),
      );
    } else {
      const normX = Math.max(0, Math.min(1, (pt.x - cropRect.x) / cropRect.w));
      const normY = Math.max(0, Math.min(1, (pt.y - cropRect.y) / cropRect.h));
      setActiveShape({
        type: toolMode,
        x1: pointerStateRef.current.startNormX,
        y1: pointerStateRef.current.startNormY,
        x2: normX,
        y2: normY,
        strokeWidth,
      });
    }
  };

  const handlePointerUp = () => {
    if (!pointerStateRef.current.isDragging) return;
    pointerStateRef.current.isDragging = false;

    if (toolMode !== 'pan' && activeShape) {
      const dist = Math.hypot(
        (activeShape.x2 - activeShape.x1) * cropRect.w,
        (activeShape.y2 - activeShape.y1) * cropRect.h,
      );
      if (dist >= 8) {
        setShapes((prev) => [
          ...prev,
          {
            ...activeShape,
            id: `shp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          },
        ]);
      }
      setActiveShape(null);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.1 : 0.1;
    setZoom((prev) => Math.max(1, Math.min(4, Number((prev + delta).toFixed(2)))));
  };

  const handleConfirm = useCallback(async () => {
    if (!imgEl) return;

    // Export at true natural cropped resolution, capped at MAX_EXPORT_DIM (1280px)
    const naturalCropW = cropRect.w / scale;
    const naturalCropH = cropRect.h / scale;
    const clampRatio = Math.min(1, MAX_EXPORT_DIM / Math.max(naturalCropW, naturalCropH));
    const outW = Math.max(120, Math.round(naturalCropW * clampRatio));
    const outH = Math.max(120, Math.round(naturalCropH * clampRatio));

    const exportFactor = outW / cropRect.w;

    const offscreen = document.createElement('canvas');
    offscreen.width = outW;
    offscreen.height = outH;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);

    ctx.save();
    ctx.translate(outW / 2 + pan.x * exportFactor, outH / 2 + pan.y * exportFactor);
    ctx.rotate((rotDeg * Math.PI) / 180);
    ctx.drawImage(
      imgEl,
      (-imgEl.naturalWidth * scale * exportFactor) / 2,
      (-imgEl.naturalHeight * scale * exportFactor) / 2,
      imgEl.naturalWidth * scale * exportFactor,
      imgEl.naturalHeight * scale * exportFactor,
    );
    ctx.restore();

    if (hasToneAdjustment) {
      applyBrightnessContrastToCanvas(ctx, 0, 0, outW, outH, brightness, contrast);
    }

    for (const s of shapes) {
      drawShape(ctx, s, 0, 0, outW, outH, exportFactor);
    }

    try {
      const blob = await canvasToJpegBlob(offscreen, 0.8);
      const dataUrl = await blobToDataUrl(blob);
      onConfirm({ dataUrl, width: outW, height: outH, blob });
    } catch {
      const dataUrl = encodeCanvasOptimized(offscreen, 0.8);
      onConfirm({ dataUrl, width: outW, height: outH });
    }
  }, [imgEl, cropRect, scale, pan, rotDeg, shapes, onConfirm, brightness, contrast, hasToneAdjustment]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        setShapes((prev) => prev.slice(0, -1));
      } else if (e.key === 'Enter') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== 'BUTTON' && tag !== 'SELECT' && tag !== 'TEXTAREA') {
          e.preventDefault();
          handleConfirm();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onCancel, handleConfirm]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-2 backdrop-blur-[2px] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Cắt và đánh dấu ảnh kiểm tra"
    >
      <div className="flex max-h-[94dvh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
        {/* Modal Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2.5 sm:px-5 sm:py-3.5 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-900 sm:text-base dark:text-slate-100">
              Chỉnh sửa &amp; Đánh dấu lỗi hiện trường
            </h2>
            {imageName && (
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">{imageName}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="shrink-0 rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Toolbar + Canvas Area */}
        <div className="flex-1 overflow-y-auto">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 sm:gap-3 sm:px-5 sm:py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
            {/* Tool modes */}
            <div className="flex flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setToolMode('pan')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-1.5 text-xs font-medium transition-colors sm:px-2.5 ${
                  toolMode === 'pan'
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <Move className="h-3.5 w-3.5" />
                Di chuyển / Cắt
              </button>
              <button
                type="button"
                onClick={() => setToolMode('rect')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-1.5 text-xs font-medium transition-colors sm:px-2.5 ${
                  toolMode === 'rect'
                    ? 'bg-red-600 text-white'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <Square className="h-3.5 w-3.5" />
                Khung đỏ
              </button>
              <button
                type="button"
                onClick={() => setToolMode('circle')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-1.5 text-xs font-medium transition-colors sm:px-2.5 ${
                  toolMode === 'circle'
                    ? 'bg-red-600 text-white'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <Circle className="h-3.5 w-3.5" />
                Khoanh tròn
              </button>
              <button
                type="button"
                onClick={() => setToolMode('arrow')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-1.5 text-xs font-medium transition-colors sm:px-2.5 ${
                  toolMode === 'arrow'
                    ? 'bg-red-600 text-white'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <ArrowUpRight className="h-3.5 w-3.5" />
                Mũi tên đỏ
              </button>
            </div>

            {/* Aspect Presets */}
            <div className="flex flex-wrap items-center gap-1">
              {ASPECT_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setAspectKey(opt.key)}
                  className={`whitespace-nowrap rounded border px-2 py-1 text-xs font-medium transition-colors sm:px-2.5 ${
                    aspectKey === opt.key
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Ink-Saver Contrast & Brightness Strip for Dark Factory Photos */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 text-xs sm:px-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (isInkSaverPresetActive) {
                    setBrightness(100);
                    setContrast(100);
                  } else {
                    setBrightness(120);
                    setContrast(126);
                  }
                }}
                aria-pressed={isInkSaverPresetActive}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  isInkSaverPresetActive
                    ? 'border-amber-600 bg-amber-50 text-amber-900 dark:border-amber-500/70 dark:bg-amber-950/60 dark:text-amber-300'
                    : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                }`}
                title="Tăng sáng và tương phản cho ảnh chụp thiếu sáng để in laser đen-trắng rõ nét và tiết kiệm mực"
              >
                <Sun className="h-3.5 w-3.5" />
                In ĐT · Sáng rõ
              </button>

              <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <Sun className="h-3.5 w-3.5 text-slate-400" />
                <span className="hidden sm:inline">Sáng:</span>
                <input
                  type="range"
                  min={80}
                  max={160}
                  step={2}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="w-20 accent-slate-900 dark:accent-slate-100"
                  aria-label="Độ sáng ảnh"
                />
                <span className="font-mono-tabular w-9 text-[11px] font-semibold">
                  {brightness}%
                </span>
              </label>

              <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <Contrast className="h-3.5 w-3.5 text-slate-400" />
                <span className="hidden sm:inline">Tương phản:</span>
                <input
                  type="range"
                  min={80}
                  max={160}
                  step={2}
                  value={contrast}
                  onChange={(e) => setContrast(Number(e.target.value))}
                  className="w-20 accent-slate-900 dark:accent-slate-100"
                  aria-label="Độ tương phản ảnh"
                />
                <span className="font-mono-tabular w-9 text-[11px] font-semibold">
                  {contrast}%
                </span>
              </label>
            </div>

            {hasToneAdjustment && (
              <button
                type="button"
                onClick={() => {
                  setBrightness(100);
                  setContrast(100);
                }}
                className="whitespace-nowrap rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Đặt lại ánh sáng
              </button>
            )}
          </div>

          {/* Interactive Canvas Viewport */}
          <div className="flex flex-col items-center justify-center bg-slate-900 p-2 sm:p-3 dark:bg-slate-950">
            <canvas
              ref={canvasRef}
              style={{ width: '100%', maxWidth: `${CANVAS_W}px`, aspectRatio: `${CANVAS_W} / ${CANVAS_H}` }}
              className={`touch-none rounded select-none ${
                toolMode === 'pan' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
              }`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onWheel={handleWheel}
            />
          </div>
        </div>

        {/* Bottom Controls */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 bg-white px-3 py-2.5 sm:gap-4 sm:px-5 sm:py-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-2.5 sm:gap-4">
            {/* Zoom */}
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.2).toFixed(2))))}
                className="rounded border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                title="Thu nhỏ"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <input
                type="range"
                min={1}
                max={4}
                step={0.05}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="w-20 accent-slate-900 sm:w-24 dark:accent-slate-100"
                aria-label="Mức phóng to"
              />
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(4, Number((z + 0.2).toFixed(2))))}
                className="rounded border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                title="Phóng to"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <span className="font-mono-tabular w-9 text-xs text-slate-600 sm:w-11 dark:text-slate-300">
                {zoom.toFixed(1)}x
              </span>
            </div>

            {/* Rotate 90 */}
            <div className="flex items-center gap-1 sm:border-l sm:border-slate-200 sm:pl-4 dark:sm:border-slate-800">
              <button
                type="button"
                onClick={() => setRotDeg((r) => (r + 270) % 360)}
                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 sm:px-2.5 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                title="Xoay trái 90°"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                90°
              </button>
              <button
                type="button"
                onClick={() => setRotDeg((r) => (r + 90) % 360)}
                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 sm:px-2.5 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                title="Xoay phải 90°"
              >
                <RotateCw className="h-3.5 w-3.5" />
                90°
              </button>
            </div>

            {/* Annotation controls */}
            <div className="flex items-center gap-1.5 sm:border-l sm:border-slate-200 sm:pl-4 dark:sm:border-slate-800">
              <label className="text-xs text-slate-500 dark:text-slate-400">Nét vẽ:</label>
              <select
                value={strokeWidth}
                onChange={(e) => setStrokeWidth(Number(e.target.value))}
                className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value={2}>Mảnh</option>
                <option value={3}>Vừa</option>
                <option value={5}>Đậm</option>
              </select>
              <button
                type="button"
                disabled={shapes.length === 0}
                onClick={() => setShapes((prev) => prev.slice(0, -1))}
                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1.5 text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-40 sm:py-1 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                title="Hoàn tác nét vẽ"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={shapes.length === 0}
                onClick={() => setShapes([])}
                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1.5 text-xs text-red-600 hover:bg-red-50 disabled:opacity-40 sm:py-1 dark:border-slate-700 dark:text-red-400 dark:hover:bg-red-950/50"
                title="Xóa hết đánh dấu"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex w-full items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 whitespace-nowrap rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:flex-initial dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 sm:flex-initial dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <Check className="h-3.5 w-3.5" />
              Lưu ảnh vào dòng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
