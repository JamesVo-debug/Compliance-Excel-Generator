import { CroppedImage, StagingPhoto } from '../types/report';
import { createId } from '../data/presets';

const MAX_STAGING_DIMENSION = 1200;
const MAX_REPORT_DIMENSION = 1000;

export type PhotoSortMode = 'custom' | 'name-asc' | 'name-desc' | 'time-asc' | 'time-desc';

export function isSupportedImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  return /\.(webp|jpe?g|png|gif|bmp|avif|heic|heif)$/i.test(file.name);
}

/**
 * Encodes a canvas into compact WebP when supported by the browser (including iOS 16+ Safari),
 * automatically falling back to compact JPEG if the browser doesn't support WebP encoding
 * (e.g. older WebKit returning PNG instead of WebP).
 */
export function encodeCanvasOptimized(
  canvas: HTMLCanvasElement,
  quality = 0.78,
): string {
  try {
    const webpUrl = canvas.toDataURL('image/webp', quality);
    if (webpUrl.startsWith('data:image/webp')) {
      return webpUrl;
    }
  } catch {
    // fall through to JPEG
  }
  return canvas.toDataURL('image/jpeg', Math.min(0.86, quality + 0.04));
}

/**
 * Converts a WebP (or any non-JPEG/PNG) dataUrl to JPEG for universal ExcelJS & Outlook Classic support.
 */
export async function ensureExcelCompatibleDataUrl(dataUrl: string): Promise<{
  dataUrl: string;
  extension: 'jpeg' | 'png' | 'gif';
}> {
  if (dataUrl.startsWith('data:image/png')) {
    return { dataUrl, extension: 'png' };
  }
  if (dataUrl.startsWith('data:image/gif')) {
    return { dataUrl, extension: 'gif' };
  }
  if (dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg')) {
    return { dataUrl, extension: 'jpeg' };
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
    return { dataUrl, extension: 'jpeg' };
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
  quality = 0.78,
): Promise<StagingPhoto> {
  const dataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(dataUrl);

  let targetW = img.naturalWidth;
  let targetH = img.naturalHeight;
  if (targetW > maxDimension || targetH > maxDimension) {
    const ratio = Math.min(maxDimension / targetW, maxDimension / targetH);
    targetW = Math.round(targetW * ratio);
    targetH = Math.round(targetH * ratio);
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ xử lý ảnh Canvas');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  // Compress as lightweight .webp (or JPEG fallback) so mobile RAM & IndexedDB stay fast
  const compressedUrl = encodeCanvasOptimized(canvas, quality);

  return {
    id: createId('photo'),
    name: file.name || 'anh_hien_truong.webp',
    dataUrl: compressedUrl,
    width: targetW,
    height: targetH,
    addedAt: Date.now(),
    lastModified: file.lastModified || Date.now(),
  };
}

/**
 * Fast mobile camera capture compressor: converts phone photo directly to <=1000px WebP (~40-80KB)
 * and returns a ready-to-save CroppedImage + StagingPhoto pair.
 */
export async function processCameraCaptureFile(file: File): Promise<{
  stagingPhoto: StagingPhoto;
  croppedImage: CroppedImage;
}> {
  const staged = await fileToStagingPhoto(file, MAX_REPORT_DIMENSION, 0.78);
  const cropped: CroppedImage = {
    id: createId('img'),
    dataUrl: staged.dataUrl,
    width: staged.width,
    height: staged.height,
    sourceId: staged.id,
  };
  return { stagingPhoto: staged, croppedImage: cropped };
}

/**
 * Processes a large batch of photos (e.g. 40+ .webp/.jpg files) in small chunks
 * so the browser UI remains responsive and displays live progress.
 */
export async function processImageBatch(
  files: FileList | File[],
  onProgress?: (completed: number, total: number) => void,
): Promise<StagingPhoto[]> {
  const imageFiles = Array.from(files).filter(isSupportedImageFile);
  if (imageFiles.length === 0) return [];

  // Default initial order: natural filename ascending so IMG_2 comes before IMG_10
  imageFiles.sort((a, b) =>
    a.name.localeCompare(b.name, 'vi', { numeric: true, sensitivity: 'base' }),
  );

  const results: StagingPhoto[] = [];
  const chunkSize = 4;

  for (let i = 0; i < imageFiles.length; i += chunkSize) {
    const chunk = imageFiles.slice(i, i + chunkSize);
    const processed = await Promise.all(
      chunk.map((file) =>
        fileToStagingPhoto(file).catch(() => null),
      ),
    );
    for (const item of processed) {
      if (item) results.push(item);
    }
    onProgress?.(Math.min(i + chunk.length, imageFiles.length), imageFiles.length);
    // Yield to browser paint
    await new Promise((r) => setTimeout(r, 0));
  }

  return results;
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
  }
  return copy;
}

export async function stagingPhotoToCroppedImage(photo: StagingPhoto): Promise<CroppedImage> {
  if (photo.width <= MAX_REPORT_DIMENSION && photo.height <= MAX_REPORT_DIMENSION) {
    return {
      id: createId('img'),
      dataUrl: photo.dataUrl,
      width: photo.width,
      height: photo.height,
      sourceId: photo.id,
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
    };
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return {
    id: createId('img'),
    dataUrl: encodeCanvasOptimized(canvas, 0.8),
    width: w,
    height: h,
    sourceId: photo.id,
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
