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
 * Encodes a canvas into compact JPEG for universal compatibility across Zalo (Desktop/Web/Mobile),
 * Classic Outlook, Microsoft Excel, and iOS/Android photo viewers while keeping payloads small.
 */
export function encodeCanvasOptimized(
  canvas: HTMLCanvasElement,
  quality = 0.78,
): string {
  return canvas.toDataURL('image/jpeg', Math.min(0.86, quality + 0.04));
}

/**
 * Converts any WebP/AVIF/BMP (or non-JPEG/PNG/GIF) dataUrl to JPEG for universal ExcelJS & Classic Outlook support.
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

  // Compress as lightweight .jpg so Zalo, Classic Outlook, Excel, and mobile RAM stay fast & compatible
  const compressedUrl = encodeCanvasOptimized(canvas, quality);

  return {
    id: createId('photo'),
    name: file.name || 'anh_hien_truong.jpg',
    dataUrl: compressedUrl,
    width: targetW,
    height: targetH,
    addedAt: Date.now(),
    lastModified: file.lastModified || Date.now(),
  };
}

/**
 * Fast mobile camera capture compressor: converts phone photo directly to <=1000px JPEG (~50-90KB)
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
