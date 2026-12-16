import { PhotoConcern } from '../types/report';

export type SniffedImageType = 'jpeg' | 'png' | 'gif' | 'other' | 'invalid';

/** Reads the first bytes of an image instead of trusting its label. No DOM access. */
export function sniffImageDataUrl(dataUrl: string | undefined | null): SniffedImageType {
  if (typeof dataUrl !== 'string') return 'invalid';
  const m = dataUrl.match(/^data:[^,]*;base64,/i);
  if (!m) return 'invalid';
  const head = dataUrl.slice(m[0].length, m[0].length + 24);
  if (dataUrl.length - m[0].length < 40) return 'invalid';
  let bytes: string;
  try {
    bytes = atob(head);
  } catch {
    return 'invalid';
  }
  if (bytes.startsWith('\xFF\xD8\xFF')) return 'jpeg';
  if (bytes.startsWith('\x89PNG\r\n\x1A\n')) return 'png';
  if (bytes.startsWith('GIF8')) return 'gif';
  return 'other';
}

/**
 * Flags only clearly bad photos. `gray` is a small (≤ 320 px) greyscale copy, so this costs about
 * a millisecond per photo. Thresholds are deliberately forgiving: a false alarm wastes attention.
 */
export function assessPhoto(
  gray: Uint8ClampedArray | number[],
  w: number,
  h: number,
  fullWidth: number,
  fullHeight: number,
): PhotoConcern | undefined {
  if (Math.min(fullWidth, fullHeight) < 200) return 'small';
  if (w < 3 || h < 3) return undefined;
  let sum = 0;
  for (let i = 0; i < w * h; i += 1) sum += gray[i];
  const mean = sum / (w * h);
  if (mean < 32) return 'dark';
  if (mean > 245) return 'bright';

  let lapSum = 0;
  let lapSq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      const v = gray[i - 1] + gray[i + 1] + gray[i - w] + gray[i + w] - 4 * gray[i];
      lapSum += v;
      lapSq += v * v;
      n += 1;
    }
  }
  const variance = lapSq / n - (lapSum / n) ** 2;
  return variance < 12 ? 'blurry' : undefined;
}

export const PHOTO_CONCERN_TEXT: Record<PhotoConcern, string> = {
  dark: 'Ảnh hơi tối',
  bright: 'Ảnh chói sáng',
  blurry: 'Ảnh có thể bị mờ',
  small: 'Ảnh khá nhỏ',
};
