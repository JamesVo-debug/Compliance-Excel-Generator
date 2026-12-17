import { CroppedImage, PhotoConcern, PhotoContributor, StagingPhoto } from '../types/report';
import { createId } from '../data/presets';
import { assessPhoto, sniffImageDataUrl } from './photoChecks';
import { logTechnical } from './techLog';
import { getPhotoBlobFromIndexedDB, savePhotoBlobToIndexedDB } from './storage';

const MAX_STAGING_DIMENSION = 1280;
const MAX_REPORT_DIMENSION = 1280;
const SINGLE_PASS_JPEG_QUALITY = 0.8;

export type PhotoSortMode =
  | 'custom'
  | 'name-asc'
  | 'name-desc'
  | 'time-asc'
  | 'time-desc'
  | 'contributor';

export function isHeicFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (
    mime === 'image/heic' ||
    mime === 'image/heif' ||
    mime === 'image/heic-sequence' ||
    mime === 'image/heif-sequence'
  ) {
    return true;
  }
  return /\.(heic|heif)$/i.test(file.name);
}

export function isSupportedImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  return /\.(webp|jpe?g|png|gif|bmp|avif|heic|heif)$/i.test(file.name);
}

/**
 * Encodes a canvas into compact JPEG (80% default) for universal compatibility across Zalo,
 * Classic Outlook, Microsoft Excel, and Google Drive uploads with zero format conversion.
 */
export function encodeCanvasOptimized(
  canvas: HTMLCanvasElement,
  quality = SINGLE_PASS_JPEG_QUALITY,
): string {
  return canvas.toDataURL('image/jpeg', quality);
}

export function canvasToJpegBlob(
  canvas: HTMLCanvasElement,
  quality = SINGLE_PASS_JPEG_QUALITY,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Không thể nén ảnh JPEG'));
        }
      },
      'image/jpeg',
      quality,
    );
  });
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Không thể chuyển Blob sang DataURL'));
      }
    };
    reader.onerror = () => reject(new Error('Lỗi đọc Blob ảnh'));
    reader.readAsDataURL(blob);
  });
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    return new Blob([], { type: 'image/jpeg' });
  }
  const header = dataUrl.slice(0, commaIdx);
  const mimeMatch = header.match(/data:([^;]+)/i);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const base64 = dataUrl.slice(commaIdx + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

async function decodeBlobWithBrowser(blob: Blob): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup?: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob, {
        imageOrientation: 'from-image',
      });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => {
          try {
            bitmap.close();
          } catch {
            // ignore
          }
        },
      };
    } catch {
      // Fall through to HTMLImageElement object URL fallback
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await loadImageElement(objectUrl);
    return {
      source: img,
      width: Math.max(1, img.naturalWidth || 800),
      height: Math.max(1, img.naturalHeight || 600),
      cleanup: () => {
        URL.revokeObjectURL(objectUrl);
      },
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

async function convertHeicToJpegBlob(file: File): Promise<Blob> {
  const heicModule = await import('heic2any');
  const heic2anyFn =
    typeof heicModule.default === 'function'
      ? heicModule.default
      : (heicModule as unknown as (opts: {
          blob: Blob;
          toType?: string;
          quality?: number;
        }) => Promise<Blob | Blob[]>);
  const converted = await heic2anyFn({
    blob: file,
    toType: 'image/jpeg',
    quality: 0.85,
  });
  const resultBlob = Array.isArray(converted) ? converted[0] : converted;
  if (!(resultBlob instanceof Blob) || resultBlob.size === 0) {
    throw new Error('Không thể giải mã ảnh HEIC/HEIF');
  }
  return resultBlob;
}

async function decodeFileRespectingExif(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup?: () => void;
}> {
  try {
    return await decodeBlobWithBrowser(file);
  } catch (nativeErr) {
    if (!isHeicFile(file)) {
      throw nativeErr;
    }
    const jpegBlob = await convertHeicToJpegBlob(file);
    return decodeBlobWithBrowser(jpegBlob);
  }
}

/**
 * Converts any WebP/AVIF/BMP (or non-JPEG/PNG/GIF) dataUrl to JPEG for universal ExcelJS & Classic Outlook support.
 */
export async function ensureExcelCompatibleDataUrl(dataUrl: string): Promise<{
  dataUrl: string;
  extension: 'jpeg' | 'png' | 'gif';
}> {
  // Trust the bytes, not the label: a mislabelled picture makes Excel "repair" the whole file.
  const actualType = sniffImageDataUrl(dataUrl);
  if (actualType === 'invalid') {
    throw new Error('Ảnh không có nội dung');
  }
  if (actualType !== 'other') {
    return { dataUrl, extension: actualType };
  }

  // Transcode WebP / AVIF / BMP / etc. -> JPEG on-the-fly during Excel export
  const img = await loadImageElement(dataUrl);
  const w = Math.max(1, img.naturalWidth || 800);
  const h = Math.max(1, img.naturalHeight || 600);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Không thể chuyển đổi ảnh sang định dạng JPEG cho Excel');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.85),
    extension: 'jpeg',
  };
}

/**
 * Same as {@link ensureExcelCompatibleDataUrl}, but a picture that cannot be read returns null so
 * one bad photo never blocks the whole report.
 */
export async function tryExcelImage(
  img: Pick<CroppedImage, 'id' | 'dataUrl'>,
  brightenForPrint = false,
): Promise<{ dataUrl: string; extension: 'jpeg' | 'png' | 'gif' } | null> {
  try {
    return brightenForPrint
      ? await applyInkSaverFilterToDataUrl(img.dataUrl)
      : await ensureExcelCompatibleDataUrl(img.dataUrl);
  } catch (err) {
    logTechnical('Đưa ảnh vào Excel', err, img.id);
    return null;
  }
}

/** Computes a 64-bit difference hash (9x8 grayscale) to catch re-compressed Zalo duplicate photos. */
export function computeCanvasDHash(canvas: HTMLCanvasElement): string | undefined {
  try {
    const small = document.createElement('canvas');
    small.width = 9;
    small.height = 8;
    const ctx = small.getContext('2d', { willReadFrequently: true });
    if (!ctx) return undefined;
    ctx.drawImage(canvas, 0, 0, 9, 8);
    const { data } = ctx.getImageData(0, 0, 9, 8);
    let hex = '';
    for (let y = 0; y < 8; y += 1) {
      let byte = 0;
      for (let x = 0; x < 8; x += 1) {
        const i1 = (y * 9 + x) * 4;
        const i2 = (y * 9 + x + 1) * 4;
        const l1 = data[i1] * 0.299 + data[i1 + 1] * 0.587 + data[i1 + 2] * 0.114;
        const l2 = data[i2] * 0.299 + data[i2 + 1] * 0.587 + data[i2 + 2] * 0.114;
        if (l1 > l2) {
          byte |= 1 << (7 - x);
        }
      }
      hex += byte.toString(16).padStart(2, '0');
    }
    return hex;
  } catch {
    return undefined;
  }
}

export function dHashDistance(a?: string, b?: string): number {
  if (!a || !b || a.length !== 16 || b.length !== 16) return 64;
  let dist = 0;
  for (let i = 0; i < 16; i += 2) {
    let x = parseInt(a.slice(i, i + 2), 16) ^ parseInt(b.slice(i, i + 2), 16);
    while (x > 0) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

export function findSimilarPhotos<T extends { id: string; dHash?: string; dataUrl?: string }>(
  photos: T[],
  maxDistance = 8,
): Map<string, { id: string; index: number; distance: number }[]> {
  const result = new Map<string, { id: string; index: number; distance: number }[]>();
  for (let i = 0; i < photos.length; i += 1) {
    const a = photos[i];
    if (!a.dHash && !a.dataUrl) continue;
    for (let j = i + 1; j < photos.length; j += 1) {
      const b = photos[j];
      const exactData = Boolean(a.dataUrl && b.dataUrl && a.dataUrl === b.dataUrl);
      const dist = exactData ? 0 : dHashDistance(a.dHash, b.dHash);
      if (dist <= maxDistance) {
        const listA = result.get(a.id) ?? [];
        listA.push({ id: b.id, index: j, distance: dist });
        result.set(a.id, listA);
        const listB = result.get(b.id) ?? [];
        listB.push({ id: a.id, index: i, distance: dist });
        result.set(b.id, listB);
      }
    }
  }
  return result;
}

/** Looks at a small copy of the photo; any problem here simply means "nothing to report". */
function findPhotoConcern(canvas: HTMLCanvasElement): PhotoConcern | undefined {
  try {
    const scale = Math.min(1, 320 / Math.max(canvas.width, canvas.height));
    const w = Math.max(1, Math.round(canvas.width * scale));
    const h = Math.max(1, Math.round(canvas.height * scale));
    const small = document.createElement('canvas');
    small.width = w;
    small.height = h;
    const ctx = small.getContext('2d', { willReadFrequently: true });
    if (!ctx) return undefined;
    ctx.drawImage(canvas, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);
    const gray = new Uint8ClampedArray(w * h);
    for (let i = 0; i < gray.length; i += 1) {
      gray[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
    }
    return assessPhoto(gray, w, h, canvas.width, canvas.height);
  } catch {
    return undefined;
  }
}

/**
 * Applies brightness and contrast adjustments directly on canvas pixels (works identically
 * across Chrome, Edge, and iOS Safari where ctx.filter may vary).
 */
export function applyBrightnessContrastToCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  brightnessPct: number,
  contrastPct: number,
): void {
  if (brightnessPct === 100 && contrastPct === 100) return;
  const rx = Math.max(0, Math.round(x));
  const ry = Math.max(0, Math.round(y));
  const rw = Math.max(1, Math.round(w));
  const rh = Math.max(1, Math.round(h));

  const imgData = ctx.getImageData(rx, ry, rw, rh);
  const data = imgData.data;
  const bFactor = brightnessPct / 100;
  const cFactor = contrastPct / 100;

  // Build 256-entry LUT for ultra-fast O(1) lookup per channel
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v += 1) {
    lut[v] = Math.round((v * bFactor - 128) * cFactor + 128);
  }

  for (let i = 0; i < data.length; i += 4) {
    data[i] = lut[data[i]];
    data[i + 1] = lut[data[i + 1]];
    data[i + 2] = lut[data[i + 2]];
  }
  ctx.putImageData(imgData, rx, ry);
}

/**
 * Enhances a finding image for black-and-white laser printing (opens up dark shadows in
 * factory floors and increases edge contrast to save toner and keep defects clearly legible).
 */
export async function applyInkSaverFilterToDataUrl(
  dataUrl: string,
  brightnessPct = 120,
  contrastPct = 126,
): Promise<{
  dataUrl: string;
  extension: 'jpeg' | 'png' | 'gif';
}> {
  const safe = await ensureExcelCompatibleDataUrl(dataUrl);
  try {
    const img = await loadImageElement(safe.dataUrl);
    const w = Math.max(1, img.naturalWidth || 800);
    const h = Math.max(1, img.naturalHeight || 600);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return safe;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    applyBrightnessContrastToCanvas(ctx, 0, 0, w, h, brightnessPct, contrastPct);

    return {
      dataUrl: canvas.toDataURL('image/jpeg', 0.85),
      extension: 'jpeg',
    };
  } catch {
    return safe;
  }
}

export async function convertDataUrlToJpegBlob(dataUrl: string, quality = 0.88): Promise<Blob> {
  const safe = await ensureExcelCompatibleDataUrl(dataUrl);
  const finalDataUrl =
    safe.extension === 'jpeg'
      ? safe.dataUrl
      : await (async () => {
          const img = await loadImageElement(safe.dataUrl);
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, img.naturalWidth || 800);
          canvas.height = Math.max(1, img.naturalHeight || 600);
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Không thể tạo ảnh JPEG');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL('image/jpeg', quality);
        })();

  const res = await fetch(finalDataUrl);
  return res.blob();
}

export async function shareOrDownloadImageAsJpg(
  dataUrl: string,
  filenameBase = 'anh_kiem_tra',
): Promise<'shared' | 'downloaded'> {
  const blob = await convertDataUrlToJpegBlob(dataUrl, 0.88);
  const safeName = `${filenameBase.replace(/[^a-zA-Z0-9_-]+/g, '_')}.jpg`;
  const file = new File([blob], safeName, { type: 'image/jpeg' });

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        files: [file],
        title: safeName,
      });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
      // Fall through to direct download if Web Share fails
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}

export function buildBackupPhotoFilename(
  file: File,
  areaHint?: string,
  indexOffset = 0,
): string {
  const now = new Date(Date.now() + indexOffset * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const cleanArea = (areaHint || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  const extMatch = file.name.match(/\.(jpe?g|png|heic|heif|webp)$/i);
  const ext = extMatch
    ? extMatch[1].toLowerCase() === 'jpeg'
      ? 'jpg'
      : extMatch[1].toLowerCase()
    : file.type === 'image/png'
      ? 'png'
      : file.type === 'image/heic' || file.type === 'image/heif'
        ? 'heic'
        : 'jpg';
  return cleanArea
    ? `KiemTra_${cleanArea}_${stamp}.${ext}`
    : `KiemTra_${stamp}.${ext}`;
}

/**
 * Triggers a direct device download of the original captured camera File so it is
 * stored outside browser cache (Android Downloads/Gallery or iPhone Files app).
 */
export function downloadOriginalPhotoToDevice(
  file: File,
  areaHint?: string,
  indexOffset = 0,
): string {
  const filename = buildBackupPhotoFilename(file, areaHint, indexOffset);
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return filename;
}

/**
 * Exports one or more captured photos as JPEG files via the OS Share Sheet
 * ("Save X Images" directly to Apple Photos Album on iOS) or falls back to Downloads.
 */
export async function saveImagesBatchToAlbum(
  items: Array<{ dataUrl: string; filenameBase?: string }>,
): Promise<{ mode: 'shared' | 'downloaded'; count: number }> {
  if (items.length === 0) {
    return { mode: 'downloaded', count: 0 };
  }

  const files: File[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const blob = await convertDataUrlToJpegBlob(item.dataUrl, 0.9);
    const base = (item.filenameBase || `anh_kiem_tra_${i + 1}`)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40);
    files.push(new File([blob], `${base || `anh_${i + 1}`}.jpg`, { type: 'image/jpeg' }));
  }

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files })
  ) {
    try {
      await navigator.share({
        files,
        title: `Lưu ${files.length} ảnh kiểm tra vào Album`,
      });
      return { mode: 'shared', count: files.length };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
      // Fall through to individual downloads
    }
  }

  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    if (i < files.length - 1) {
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  return { mode: 'downloaded', count: files.length };
}

/**
 * Estimates human-readable size of a base64 DataURL in KB.
 */
export function estimateDataUrlKb(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return 0;
  const base64Len = dataUrl.length - commaIdx - 1;
  return Math.max(1, Math.round((base64Len * 3) / 4 / 1024));
}

export async function fileToStagingPhoto(
  file: File,
  maxDimension = MAX_STAGING_DIMENSION,
  quality = SINGLE_PASS_JPEG_QUALITY,
  contributor?: PhotoContributor,
): Promise<StagingPhoto> {
  const decoded = await decodeFileRespectingExif(file);
  let canvas: HTMLCanvasElement | null = null;

  try {
    let targetW = decoded.width;
    let targetH = decoded.height;
    if (targetW > maxDimension || targetH > maxDimension) {
      const ratio = Math.min(maxDimension / targetW, maxDimension / targetH);
      targetW = Math.max(1, Math.round(targetW * ratio));
      targetH = Math.max(1, Math.round(targetH * ratio));
    }

    canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Trình duyệt không hỗ trợ xử lý ảnh Canvas');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(decoded.source, 0, 0, targetW, targetH);

    // Single-pass resize + 80% JPEG compression -> stored as .jpg Blob in IndexedDB
    const concern = findPhotoConcern(canvas);
    const dHash = computeCanvasDHash(canvas);
    const jpegBlob = await canvasToJpegBlob(canvas, quality);
    const id = createId('photo');
    await savePhotoBlobToIndexedDB(id, jpegBlob, targetW, targetH);
    const compressedUrl = await blobToDataUrl(jpegBlob);

    return {
      id,
      name: file.name || 'anh_hien_truong.jpg',
      dataUrl: compressedUrl,
      width: targetW,
      height: targetH,
      addedAt: Date.now(),
      lastModified: file.lastModified || Date.now(),
      concern,
      ...(dHash ? { dHash } : {}),
      ...(contributor ? { contributor } : {}),
    };
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    decoded.cleanup?.();
  }
}

/**
 * Fast mobile camera capture compressor: single-pass resize to <=1280px JPEG (0.80 quality)
 * stored directly in IndexedDB as a .jpg Blob and ready for Excel/Clipboard/Drive.
 */
export async function processCameraCaptureFile(file: File): Promise<{
  stagingPhoto: StagingPhoto;
  croppedImage: CroppedImage;
}> {
  const staged = await fileToStagingPhoto(file, MAX_REPORT_DIMENSION, SINGLE_PASS_JPEG_QUALITY);
  const croppedId = createId('img');
  const existingBlob = await getPhotoBlobFromIndexedDB(staged.id);
  if (existingBlob) {
    await savePhotoBlobToIndexedDB(croppedId, existingBlob, staged.width, staged.height);
  }
  const cropped: CroppedImage = {
    id: croppedId,
    dataUrl: staged.dataUrl,
    width: staged.width,
    height: staged.height,
    sourceId: staged.id,
    concern: staged.concern,
    ...(staged.dHash ? { dHash: staged.dHash } : {}),
    ...(staged.contributor ? { contributor: staged.contributor } : {}),
  };
  return { stagingPhoto: staged, croppedImage: cropped };
}

export interface ImageBatchReport {
  totalInput: number;
  supportedCount: number;
  convertedCount: number;
  failedFiles: string[];
  ignoredCount: number;
  /** The original files, so "Thử lại" does not need them to be picked again. */
  retryFiles?: File[];
}

/**
 * Processes a large batch of photos (e.g. 70+ .heic/.webp/.jpg files) in small chunks (2 at a time)
 * so mobile RAM stays safe, the browser UI remains responsive, and skipped/failed files are reported.
 */
export async function processImageBatch(
  files: FileList | File[],
  onProgress?: (completed: number, total: number) => void,
  onReport?: (report: ImageBatchReport) => void,
  options?: { contributor?: PhotoContributor; preserveOrder?: boolean },
): Promise<StagingPhoto[]> {
  const allFiles = Array.from(files);
  const imageFiles = allFiles.filter(isSupportedImageFile);
  const ignoredCount = allFiles.length - imageFiles.length;

  if (imageFiles.length === 0) {
    onReport?.({
      totalInput: allFiles.length,
      supportedCount: 0,
      convertedCount: 0,
      failedFiles: [],
      ignoredCount,
    });
    return [];
  }

  // Natural filename ascending unless preserveOrder is requested (e.g. Zalo hex names)
  if (!options?.preserveOrder) {
    imageFiles.sort((a, b) =>
      a.name.localeCompare(b.name, 'vi', { numeric: true, sensitivity: 'base' }),
    );
  }

  const results: StagingPhoto[] = [];
  const failedFiles: string[] = [];
  const retryFiles: File[] = [];
  const chunkSize = 2;

  for (let i = 0; i < imageFiles.length; i += chunkSize) {
    const chunk = imageFiles.slice(i, i + chunkSize);
    const processed = await Promise.all(
      chunk.map(async (file) => {
        try {
          return await fileToStagingPhoto(
            file,
            MAX_STAGING_DIMENSION,
            SINGLE_PASS_JPEG_QUALITY,
            options?.contributor,
          );
        } catch (err) {
          logTechnical('Đọc ảnh', err, `${file.name} · ${file.type || '?'} · ${file.size} bytes`);
          retryFiles.push(file);
          failedFiles.push(file.name || 'ảnh không rõ tên');
          return null;
        }
      }),
    );
    for (const item of processed) {
      if (item) results.push(item);
    }
    onProgress?.(Math.min(i + chunk.length, imageFiles.length), imageFiles.length);
    // Yield to browser paint & GC between chunks
    await new Promise((r) => setTimeout(r, 0));
  }

  onReport?.({
    totalInput: allFiles.length,
    supportedCount: imageFiles.length,
    convertedCount: results.length,
    failedFiles,
    ignoredCount,
    retryFiles,
  });

  return results;
}

export function formatImageBatchFeedback(
  report: ImageBatchReport,
  destinationLabel = 'Khay ảnh',
): { message: string; hasIssues: boolean } | null {
  if (report.totalInput === 0) return null;

  const sampleFailed =
    report.failedFiles.length > 0
      ? report.failedFiles.slice(0, 2).join(', ') +
        (report.failedFiles.length > 2 ? ` (+${report.failedFiles.length - 2})` : '')
      : '';

  if (report.convertedCount === 0) {
    if (report.failedFiles.length > 0) {
      return {
        hasIssues: true,
        message: `${report.failedFiles.length} ảnh chưa mở được (${sampleFailed})`,
      };
    }
    return {
      hasIssues: true,
      message: `Chưa có ảnh nào trong các tệp đã chọn`,
    };
  }

  const issueParts: string[] = [];
  if (report.failedFiles.length > 0) {
    issueParts.push(`${report.failedFiles.length} ảnh chưa mở được (${sampleFailed})`);
  }
  if (report.ignoredCount > 0) {
    issueParts.push(`${report.ignoredCount} tệp không phải ảnh`);
  }

  if (issueParts.length > 0) {
    return {
      hasIssues: true,
      message: `Đã thêm ${report.convertedCount} ảnh vào ${destinationLabel} · ${issueParts.join(', ')}`,
    };
  }

  return {
    hasIssues: false,
    message: `Đã thêm ${report.convertedCount} ảnh vào ${destinationLabel}`,
  };
}

export function sortStagingPhotos(photos: StagingPhoto[], mode: PhotoSortMode): StagingPhoto[] {
  if (mode === 'custom') return photos;
  const copy = [...photos];
  if (mode === 'name-asc') {
    copy.sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true, sensitivity: 'base' }));
  } else if (mode === 'name-desc') {
    copy.sort((a, b) => b.name.localeCompare(a.name, 'vi', { numeric: true, sensitivity: 'base' }));
  } else if (mode === 'time-asc') {
    copy.sort((a, b) => (a.lastModified ?? a.addedAt) - (b.lastModified ?? b.addedAt));
  } else if (mode === 'time-desc') {
    copy.sort((a, b) => (b.lastModified ?? b.addedAt) - (a.lastModified ?? a.addedAt));
  } else if (mode === 'contributor') {
    copy.sort((a, b) => {
      const ca = a.contributor === 'colleague' ? 1 : 0;
      const cb = b.contributor === 'colleague' ? 1 : 0;
      if (ca !== cb) return ca - cb;
      return (a.lastModified ?? a.addedAt) - (b.lastModified ?? b.addedAt);
    });
  }
  return copy;
}

export async function stagingPhotoToCroppedImage(photo: StagingPhoto): Promise<CroppedImage> {
  if (photo.width <= MAX_REPORT_DIMENSION && photo.height <= MAX_REPORT_DIMENSION) {
    const croppedId = createId('img');
    const sourceBlob = await getPhotoBlobFromIndexedDB(photo.id);
    if (sourceBlob) {
      await savePhotoBlobToIndexedDB(croppedId, sourceBlob, photo.width, photo.height);
    }
    return {
      id: croppedId,
      dataUrl: photo.dataUrl,
      width: photo.width,
      height: photo.height,
      sourceId: photo.id,
      concern: photo.concern,
      ...(photo.dHash ? { dHash: photo.dHash } : {}),
      ...(photo.contributor ? { contributor: photo.contributor } : {}),
    };
  }

  const img = await loadImageElement(photo.dataUrl);
  const ratio = Math.min(MAX_REPORT_DIMENSION / img.naturalWidth, MAX_REPORT_DIMENSION / img.naturalHeight);
  const w = Math.round(img.naturalWidth * ratio);
  const h = Math.round(img.naturalHeight * ratio);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      id: createId('img'),
      dataUrl: photo.dataUrl,
      width: photo.width,
      height: photo.height,
      sourceId: photo.id,
      concern: photo.concern,
      ...(photo.dHash ? { dHash: photo.dHash } : {}),
      ...(photo.contributor ? { contributor: photo.contributor } : {}),
    };
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const croppedId = createId('img');
  const blob = await canvasToJpegBlob(canvas, SINGLE_PASS_JPEG_QUALITY);
  await savePhotoBlobToIndexedDB(croppedId, blob, w, h);
  const dataUrl = await blobToDataUrl(blob);
  return {
    id: croppedId,
    dataUrl,
    width: w,
    height: h,
    sourceId: photo.id,
    concern: photo.concern,
    ...(photo.dHash ? { dHash: photo.dHash } : {}),
    ...(photo.contributor ? { contributor: photo.contributor } : {}),
  };
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Không thể đọc tệp ảnh'));
      }
    };
    reader.onerror = () => reject(new Error('Lỗi đọc tệp ảnh'));
    reader.readAsDataURL(file);
  });
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không thể tải dữ liệu ảnh'));
    img.src = src;
  });
}
