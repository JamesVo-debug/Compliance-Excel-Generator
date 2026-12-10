import { FindingRow, ReportLayoutMode } from '../types/report';
import { RowMergeMeta } from './mergeHelpers';

export const CLASSIC_EXCEL_ROW_HEIGHT_PT = 200;
export const CLASSIC_EXCEL_ROW_HEIGHT_PX = (CLASSIC_EXCEL_ROW_HEIGHT_PT * 96) / 72; // ~266.67
export const CLASSIC_PREVIEW_ROW_HEIGHT_PX = 215;
export const CLASSIC_EMAIL_ROW_HEIGHT_PX = 190;

export const OPS_EXCEL_PHOTO_ROW_HEIGHT_PT = 235;
export const OPS_EXCEL_PHOTO_ROW_HEIGHT_PX = (OPS_EXCEL_PHOTO_ROW_HEIGHT_PT * 96) / 72; // ~313.33
export const OPS_PREVIEW_PHOTO_ROW_HEIGHT_PX = 258;
export const OPS_EMAIL_PHOTO_ROW_HEIGHT_PX = 228;

export const EXCEL_COL_F_SAFE_WIDTH_PX = 700;
export const OPS_EXCEL_COL_F_SAFE_WIDTH_PX = 875;

export const PREVIEW_COL_F_USABLE_WIDTH_PX = 540;
export const OPS_PREVIEW_COL_F_USABLE_WIDTH_PX = 696;

export const EMAIL_COL_F_USABLE_WIDTH_PX = 500;
export const OPS_EMAIL_COL_F_USABLE_WIDTH_PX = 600;

export function getLayoutDimensionConfig(layoutMode: ReportLayoutMode) {
  if (layoutMode === 'ops') {
    return {
      excelColFSafeWidthPx: OPS_EXCEL_COL_F_SAFE_WIDTH_PX,
      previewColFUsableWidthPx: OPS_PREVIEW_COL_F_USABLE_WIDTH_PX,
      emailColFUsableWidthPx: OPS_EMAIL_COL_F_USABLE_WIDTH_PX,
    };
  }
  return {
    excelColFSafeWidthPx: EXCEL_COL_F_SAFE_WIDTH_PX,
    previewColFUsableWidthPx: PREVIEW_COL_F_USABLE_WIDTH_PX,
    emailColFUsableWidthPx: EMAIL_COL_F_USABLE_WIDTH_PX,
  };
}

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
  layoutMode: ReportLayoutMode = 'ops',
): SmartRowMetrics {
  const isOps = layoutMode === 'ops';
  const hasImages = row.images.length > 0;

  const catSpan = Math.max(1, mergeMeta.categorySpan || 1);
  const areaSpan = Math.max(1, mergeMeta.areaSpan || 1);

  const catLines = Math.ceil(estimateWrappedLines(row.category, isOps ? 13 : 14) / catSpan);
  const areaLines = Math.ceil(estimateWrappedLines(row.area, isOps ? 16 : 18) / areaSpan);
  const detailsLines = estimateWrappedLines(row.details, isOps ? 31 : 34);
  const ownerLines = estimateWrappedLines(row.owner, isOps ? 13 : 15);
  const dueLines = estimateWrappedLines(row.dueDate, isOps ? 13 : 16);
  const notesLines = estimateWrappedLines(row.notes, isOps ? 18 : 20);

  const maxLines = Math.max(1, catLines, areaLines, detailsLines, ownerLines, dueLines, notesLines);
  const excelTextPx = maxLines * (isOps ? 19 : 20) + 18;
  const previewTextPx = maxLines * (isOps ? 18 : 19) + 18;
  const emailTextPx = maxLines * (isOps ? 17 : 18) + 16;

  if (!smartSizingEnabled) {
    if (!isOps) {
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

    // Ops layout without smart sizing: compact rows with 0 photos to avoid blank voids,
    // and give photo rows generous room so images render noticeably larger.
    if (!hasImages) {
      const excelTargetPx = Math.max(54, excelTextPx);
      const excelHeightPt = Math.max(40, Math.round((excelTargetPx * 72) / 96));
      const excelHeightPx = (excelHeightPt * 96) / 72;
      return {
        excelHeightPt,
        excelHeightPx,
        excelMaxImgH: Math.max(40, excelHeightPx - 12),
        previewHeightPx: Math.round(Math.max(48, previewTextPx)),
        previewMaxImgH: 242,
        emailHeightPx: Math.round(Math.max(44, emailTextPx)),
        emailMaxImgH: 214,
      };
    }

    const excelHeightPx = Math.max(OPS_EXCEL_PHOTO_ROW_HEIGHT_PX, excelTextPx);
    const excelHeightPt = Math.round((excelHeightPx * 72) / 96);
    return {
      excelHeightPt,
      excelHeightPx: (excelHeightPt * 96) / 72,
      excelMaxImgH: Math.round((excelHeightPt * 96) / 72) - 12,
      previewHeightPx: Math.round(Math.max(OPS_PREVIEW_PHOTO_ROW_HEIGHT_PX, previewTextPx)),
      previewMaxImgH: OPS_PREVIEW_PHOTO_ROW_HEIGHT_PX - 14,
      emailHeightPx: Math.round(Math.max(OPS_EMAIL_PHOTO_ROW_HEIGHT_PX, emailTextPx)),
      emailMaxImgH: OPS_EMAIL_PHOTO_ROW_HEIGHT_PX - 14,
    };
  }

  const dims = getLayoutDimensionConfig(layoutMode);

  // Excel smart sizing
  const excelMaxImgAllowed = isOps ? 296 : 248;
  const excelPad = isOps ? 12 : 16;
  const excelTallestImg = computeTallestDrawnImageHeight(
    row,
    dims.excelColFSafeWidthPx - excelPad,
    8,
    excelMaxImgAllowed,
    true,
  );
  const excelTargetPx = hasImages
    ? Math.max(isOps ? 108 : 92, excelTextPx, excelTallestImg + (isOps ? 14 : 18))
    : Math.max(40, excelTextPx);
  const excelHeightPt = Math.max(30, Math.round((excelTargetPx * 72) / 96));
  const excelHeightPx = (excelHeightPt * 96) / 72;

  // Preview smart sizing (1:1 visual proportion with Excel)
  const previewMaxImgAllowed = isOps ? 242 : 195;
  const previewTallestImg = computeTallestDrawnImageHeight(
    row,
    dims.previewColFUsableWidthPx,
    6,
    previewMaxImgAllowed,
    isOps,
  );
  const previewHeightPx = hasImages
    ? Math.max(isOps ? 88 : 76, previewTextPx, previewTallestImg + (isOps ? 16 : 18))
    : Math.max(38, previewTextPx);

  // Outlook Email HTML smart sizing
  const emailMaxImgAllowed = isOps ? 216 : 175;
  const emailTallestImg = computeTallestDrawnImageHeight(
    row,
    dims.emailColFUsableWidthPx,
    6,
    emailMaxImgAllowed,
    isOps,
  );
  const emailHeightPx = hasImages
    ? Math.max(isOps ? 82 : 72, emailTextPx, emailTallestImg + 16)
    : Math.max(34, emailTextPx);

  return {
    excelHeightPt,
    excelHeightPx,
    excelMaxImgH: Math.max(40, excelHeightPx - (isOps ? 12 : 16)),
    previewHeightPx: Math.round(previewHeightPx),
    previewMaxImgH: previewMaxImgAllowed,
    emailHeightPx: Math.round(emailHeightPx),
    emailMaxImgH: emailMaxImgAllowed,
  };
}
