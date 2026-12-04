import { FindingRow } from '../types/report';
import { RowMergeMeta } from './mergeHelpers';

export const CLASSIC_EXCEL_ROW_HEIGHT_PT = 200;
export const CLASSIC_EXCEL_ROW_HEIGHT_PX = (CLASSIC_EXCEL_ROW_HEIGHT_PT * 96) / 72; // ~266.67
export const CLASSIC_PREVIEW_ROW_HEIGHT_PX = 215;
export const CLASSIC_EMAIL_ROW_HEIGHT_PX = 190;

export const EXCEL_COL_F_SAFE_WIDTH_PX = 700;
export const PREVIEW_COL_F_USABLE_WIDTH_PX = 540;
export const EMAIL_COL_F_USABLE_WIDTH_PX = 500;

function estimateWrappedLines(text: string, charsPerLine: number): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const paragraphs = trimmed.split(/\r?\n/);
  let total = 0;
  for (const p of paragraphs) {
    const clean = p.trim();
    if (!clean) {
      total += 1;
    } else {
      total += Math.max(1, Math.ceil(clean.length / charsPerLine));
    }
  }
  return total;
}

function computeTallestDrawnImageHeight(
  row: FindingRow,
  usableWidthPx: number,
  gapPx: number,
  maxAllowedHeightPx: number,
  allowUpscale: boolean,
): number {
  const count = Math.min(row.images.length, 3);
  if (count === 0) return 0;

  const slotMaxW = (usableWidthPx - gapPx * (count - 1)) / count;
  let tallest = 0;

  for (let i = 0; i < count; i += 1) {
    const img = row.images[i];
    const natW = img.width > 0 ? img.width : 800;
    const natH = img.height > 0 ? img.height : 600;
    const rawScale = Math.min(slotMaxW / natW, maxAllowedHeightPx / natH);
    const scale = allowUpscale ? rawScale : Math.min(rawScale, 1);
    const drawH = Math.max(24, Math.round(natH * scale));
    if (drawH > tallest) tallest = drawH;
  }

  return tallest;
}

export interface SmartRowMetrics {
  excelHeightPt: number;
  excelHeightPx: number;
  excelMaxImgH: number;
  previewHeightPx: number;
  previewMaxImgH: number;
  emailHeightPx: number;
  emailMaxImgH: number;
}

export function computeSmartRowMetrics(
  row: FindingRow,
  mergeMeta: Pick<RowMergeMeta, 'categorySpan' | 'areaSpan'>,
  smartSizingEnabled: boolean,
): SmartRowMetrics {
  if (!smartSizingEnabled) {
    return {
      excelHeightPt: CLASSIC_EXCEL_ROW_HEIGHT_PT,
      excelHeightPx: CLASSIC_EXCEL_ROW_HEIGHT_PX,
      excelMaxImgH: CLASSIC_EXCEL_ROW_HEIGHT_PX - 16,
      previewHeightPx: CLASSIC_PREVIEW_ROW_HEIGHT_PX,
      previewMaxImgH: 190,
      emailHeightPx: CLASSIC_EMAIL_ROW_HEIGHT_PX,
      emailMaxImgH: 175,
    };
  }

  const catSpan = Math.max(1, mergeMeta.categorySpan || 1);
  const areaSpan = Math.max(1, mergeMeta.areaSpan || 1);

  const catLines = Math.ceil(estimateWrappedLines(row.category, 14) / catSpan);
  const areaLines = Math.ceil(estimateWrappedLines(row.area, 18) / areaSpan);
  const detailsLines = estimateWrappedLines(row.details, 34);
  const ownerLines = estimateWrappedLines(row.owner, 15);
  const dueLines = estimateWrappedLines(row.dueDate, 16);
  const notesLines = estimateWrappedLines(row.notes, 20);

  const maxLines = Math.max(1, catLines, areaLines, detailsLines, ownerLines, dueLines, notesLines);
  const excelTextPx = maxLines * 20 + 18;
  const previewTextPx = maxLines * 19 + 18;
  const emailTextPx = maxLines * 18 + 16;

  const hasImages = row.images.length > 0;

  // Excel smart sizing (supports up to 280px height for tall text/single image, shrinks tightly when 0 images or wide landscape images)
  const excelMaxImgAllowed = 248;
  const excelTallestImg = computeTallestDrawnImageHeight(
    row,
    EXCEL_COL_F_SAFE_WIDTH_PX - 16,
    8,
    excelMaxImgAllowed,
    true,
  );
  const excelTargetPx = hasImages
    ? Math.max(92, excelTextPx, excelTallestImg + 18)
    : Math.max(40, excelTextPx);
  const excelHeightPt = Math.max(30, Math.round((excelTargetPx * 72) / 96));
  const excelHeightPx = (excelHeightPt * 96) / 72;

  // Preview smart sizing (1:1 visual proportion with Excel)
  const previewMaxImgAllowed = 195;
  const previewTallestImg = computeTallestDrawnImageHeight(
    row,
    PREVIEW_COL_F_USABLE_WIDTH_PX,
    6,
    previewMaxImgAllowed,
    false,
  );
  const previewHeightPx = hasImages
    ? Math.max(76, previewTextPx, previewTallestImg + 18)
    : Math.max(38, previewTextPx);

  // Outlook Email HTML smart sizing
  const emailMaxImgAllowed = 175;
  const emailTallestImg = computeTallestDrawnImageHeight(
    row,
    EMAIL_COL_F_USABLE_WIDTH_PX,
    6,
    emailMaxImgAllowed,
    false,
  );
  const emailHeightPx = hasImages
    ? Math.max(72, emailTextPx, emailTallestImg + 16)
    : Math.max(34, emailTextPx);

  return {
    excelHeightPt,
    excelHeightPx,
    excelMaxImgH: Math.max(40, excelHeightPx - 16),
    previewHeightPx: Math.round(previewHeightPx),
    previewMaxImgH: previewMaxImgAllowed,
    emailHeightPx: Math.round(emailHeightPx),
    emailMaxImgH: emailMaxImgAllowed,
  };
}
