import {
  CHECKLIST_HEADER_NOTE,
  CHECKLIST_HEADER_TITLE,
  PRE_AUDIT_BADGE_TEXT,
  prepareChecklistItemsForExport,
} from '../data/checklistDefaults';
import { ALL_SEMANTIC_ZONE_GROUPS } from '../data/factoryZones';
import {
  getEffectiveDt2PhotoOrientation,
  getEffectiveReportLayoutMode,
  getFactoryOption,
  isDt2LayoutMode,
} from '../data/presets';
import { CroppedImage, InspectionReportDraft, ReportLayoutMode } from '../types/report';
import { formatIsoToDdMmYyyy } from './dateHelpers';
import {
  computeDt2AreaMergeSpans,
  flattenDraftFindingsForDt2,
  orderDt2FindingsForSheet2,
} from './dt2FieldExport';
import { applyBrightnessContrastToCanvas, loadImageElement } from './imageHelpers';
import { computeSectionMergeSpans, getSectionRowsForRender } from './mergeHelpers';
import {
  getAreaBandColorStyle,
  getCategoryColorStyle,
  getZoneGroupVisualStyle,
} from './reportColors';
import { computeSmartRowMetrics, getLayoutDimensionConfig } from './rowSizing';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\r?\n/g, '<br/>');
}

interface SizedEmailImage {
  dataUrl: string;
  width: number;
  height: number;
}

/**
 * Downscales each image to its exact display dimensions inside Outlook's email table
 * so Word/Outlook Classic renders it at the exact intended size (never full 1000px width)
 * and keeps the clipboard HTML payload fast and lightweight for 30-40+ photos.
 */
async function prepareEmailImage(
  img: CroppedImage,
  maxW: number,
  maxH: number,
  inkSaver = false,
): Promise<SizedEmailImage> {
  const natW = img.width > 0 ? img.width : 800;
  const natH = img.height > 0 ? img.height : 600;
  const scale = Math.min(maxW / natW, maxH / natH, 1);
  const drawW = Math.max(24, Math.round(natW * scale));
  const drawH = Math.max(24, Math.round(natH * scale));

  // Render at 1.5x pixel density for crispness while specifying exact 1x HTML width/height
  const targetPxW = Math.round(drawW * 1.5);
  const targetPxH = Math.round(drawH * 1.5);

  try {
    const el = await loadImageElement(img.dataUrl);
    const canvas = document.createElement('canvas');
    canvas.width = targetPxW;
    canvas.height = targetPxH;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetPxW, targetPxH);
      ctx.drawImage(el, 0, 0, targetPxW, targetPxH);
      if (inkSaver) {
        applyBrightnessContrastToCanvas(ctx, 0, 0, targetPxW, targetPxH, 120, 126);
      }
      return {
        dataUrl: canvas.toDataURL('image/jpeg', 0.84),
        width: drawW,
        height: drawH,
      };
    }
  } catch {
    // Fall back to original only if already JPEG/PNG/GIF; never emit WebP to Classic Outlook/Zalo
    if (
      img.dataUrl.startsWith('data:image/jpeg') ||
      img.dataUrl.startsWith('data:image/jpg') ||
      img.dataUrl.startsWith('data:image/png') ||
      img.dataUrl.startsWith('data:image/gif')
    ) {
      return {
        dataUrl: img.dataUrl,
        width: drawW,
        height: drawH,
      };
    }
    throw new Error('Không thể chuyển đổi ảnh sang JPEG');
  }

  return {
    dataUrl: img.dataUrl.startsWith('data:image/webp') ? '' : img.dataUrl,
    width: drawW,
    height: drawH,
  };
}

export function computeEmailImageBoxDimensions(
  img: CroppedImage,
  slotMaxW: number,
  maxH: number,
  allowUpscale: boolean = false,
): { width: number; height: number } {
  const natW = img.width > 0 ? img.width : 800;
  const natH = img.height > 0 ? img.height : 600;
  const rawScale = Math.min(slotMaxW / natW, maxH / natH);
  const scale = allowUpscale ? rawScale : Math.min(rawScale, 1);
  return {
    width: Math.max(24, Math.round(natW * scale)),
    height: Math.max(24, Math.round(natH * scale)),
  };
}

async function buildSheet1OutlookHtml(draft: InspectionReportDraft): Promise<{
  html: string;
  plainText: string;
}> {
  const effectiveMode = getEffectiveReportLayoutMode(draft);
  const layoutMode: ReportLayoutMode = effectiveMode === 'classic' ? 'classic' : 'ops';
  const isOps = layoutMode === 'ops';
  const useGroupByArea = draft.groupByAreaInExport ?? isOps;
  const dims = getLayoutDimensionConfig(layoutMode);

  const formattedDate = formatIsoToDdMmYyyy(draft.inspectionDateIso);
  const factoryLabel = getFactoryOption(draft.factoryId).label;
  const totalIssues = draft.sections.reduce((acc, s) => acc + s.rows.length, 0);
  const totalPhotos = draft.sections.reduce(
    (acc, s) => acc + s.rows.reduce((rAcc, r) => rAcc + r.images.length, 0),
    0,
  );

  const cellFont = `font-family:'Times New Roman', Times, serif; font-size:${isOps ? '10.5pt' : '11pt'}; color:#000000;`;
  const borderCss = 'border:1px solid #000000; mso-border-alt:solid windowtext .5pt;';
  const colFInnerWidth = dims.emailColFUsableWidthPx;
  const maxImgHeight = isOps ? 216 : 175;

  const plainLines: string[] = [
    'BÁO CÁO KIỂM TRA NHÀ XƯỞNG',
    `Ngày : ${formattedDate}\tNhà máy: ${factoryLabel}`,
    ['Phân loại', 'Khu vực', 'Chi tiết', 'Người thực hiện', 'Ngày hoàn thành', 'Hình ảnh', 'Ghi chú'].join(
      '\t',
    ),
  ];

  const rowsHtml: string[] = [];

  for (const section of draft.sections) {
    const secTitle = section.title.trim() || 'LỖI MỚI';
    plainLines.push(secTitle);

    rowsHtml.push(`
      <tr>
        <td colspan="7" align="left" valign="middle"${isOps ? ' bgcolor="#E2E8F0"' : ''} style="${borderCss} ${cellFont} ${isOps ? 'background-color:#E2E8F0; color:#0F172A; padding:5px 8px;' : 'padding:3px 6px;'} font-weight:bold;">
          ${escapeHtml(secTitle)}
        </td>
      </tr>
    `);

    if (section.rows.length === 0) {
      rowsHtml.push(`
        <tr>
          <td colspan="7" align="center" valign="middle" style="${borderCss} ${cellFont} font-style:italic; color:#64748b; padding:12px;">
            (Chưa có dòng lỗi nào trong mục này)
          </td>
        </tr>
      `);
      continue;
    }

    const renderRows = getSectionRowsForRender(section.rows, useGroupByArea);
    const mergeSpans = computeSectionMergeSpans(renderRows);
    const useSmartSizing = Boolean(draft.smartRowSizing);

    for (let idx = 0; idx < renderRows.length; idx += 1) {
      const finding = renderRows[idx];
      const meta = mergeSpans[idx];
      const metrics = computeSmartRowMetrics(finding, meta, useSmartSizing, layoutMode);
      const catColor = getCategoryColorStyle(finding.category);
      const areaColor = getAreaBandColorStyle(meta.areaBandIndex, finding.area);

      plainLines.push(
        [
          finding.category,
          finding.area,
          finding.details.replace(/\r?\n/g, ' '),
          finding.owner,
          finding.dueDate,
          finding.images.length > 0 ? `[${finding.images.length} ảnh]` : '',
          finding.notes.replace(/\r?\n/g, ' '),
        ].join('\t'),
      );

      let imagesHtml = '&nbsp;';
      const imgs = finding.images.slice(0, 3);
      if (imgs.length > 0) {
        const gap = 6;
        const slotMaxW = Math.floor((colFInnerWidth - gap * (imgs.length - 1)) / imgs.length);
        const prepared = (
          await Promise.all(
            imgs.map((im) =>
              prepareEmailImage(im, slotMaxW, Math.min(maxImgHeight, metrics.emailMaxImgH)).catch(
                () => null,
              ),
            ),
          )
        ).filter((im): im is SizedEmailImage => Boolean(im && im.dataUrl));
        // Nested borderless table is required by Outlook Classic (Word engine) for side-by-side images
        const imgCells = prepared
          .map(
            (im, i) => `
              <td valign="middle" align="center" style="border:none; padding:0 ${i < prepared.length - 1 ? gap : 0}px 0 0;">
                <img src="${im.dataUrl}" width="${im.width}" height="${im.height}" alt="Ảnh lỗi ${i + 1}" style="display:block; width:${im.width}px; height:${im.height}px; border:0;" />
              </td>
            `,
          )
          .join('');
        imagesHtml = `
          <table border="0" cellspacing="0" cellpadding="0"${isOps ? ' align="center"' : ''} style="${isOps ? 'margin:0 auto; ' : ''}border-collapse:collapse; border:none;">
            <tr>${imgCells}</tr>
          </table>
        `;
      }

      const catHasColor = isOps && Boolean(finding.category.trim());
      const areaHasColor = isOps && Boolean(finding.area.trim());
      const bottomDividerCss =
        isOps && meta.isAreaBandEnd
          ? 'border-bottom:2px solid #64748B; mso-border-bottom-alt:solid #64748B 1.5pt;'
          : '';
      const nextRowMeta = mergeSpans[idx + 1];
      const colAEndsHere = !nextRowMeta || nextRowMeta.categorySpan > 0;

      const categoryTd =
        meta.categorySpan > 0
          ? `<td rowspan="${meta.categorySpan}" align="center" valign="middle"${catHasColor ? ` bgcolor="${catColor.bgHex}"` : ''} style="${borderCss} ${isOps && colAEndsHere && meta.isAreaBandEnd ? bottomDividerCss : ''} ${cellFont} ${catHasColor ? `background-color:${catColor.bgHex}; color:${catColor.textHex}; ` : ''}font-weight:bold; padding:6px;">${
              finding.category.trim() ? escapeHtml(finding.category) : '&nbsp;'
            }</td>`
          : '';

      const areaValign = isOps && meta.areaSpan >= 3 ? 'top' : 'middle';
      const areaPadding = isOps && meta.areaSpan >= 3 ? '12px 6px 6px 6px' : '6px';
      const areaTd =
        meta.areaSpan > 0
          ? `<td rowspan="${meta.areaSpan}" align="center" valign="${areaValign}"${areaHasColor ? ` bgcolor="${areaColor.colBBgHex}"` : ''} style="${borderCss} ${isOps && meta.areaSpan === 1 && meta.isAreaBandEnd ? bottomDividerCss : ''} ${cellFont} ${areaHasColor ? `background-color:${areaColor.colBBgHex}; color:${areaColor.colBTextHex}; ` : ''}font-weight:bold; padding:${areaPadding};">${
              finding.area.trim() ? escapeHtml(finding.area) : '&nbsp;'
            }</td>`
          : '';

      const textAlign = isOps ? 'center' : 'left';
      const textValign = isOps ? 'middle' : 'top';
      const imgAlign = isOps ? 'center' : 'left';
      const rowTintAttr = areaHasColor ? ` bgcolor="${areaColor.rowTintHex}"` : '';
      const rowTintCss = areaHasColor ? `background-color:${areaColor.rowTintHex}; ` : '';

      rowsHtml.push(`
        <tr style="height:${metrics.emailHeightPx}px;">
          ${categoryTd}
          ${areaTd}
          <td align="${textAlign}" valign="${textValign}"${rowTintAttr} style="${borderCss} ${bottomDividerCss} ${cellFont} ${rowTintCss}padding:6px;">${
            finding.details.trim() ? escapeHtml(finding.details) : '&nbsp;'
          }</td>
          <td align="${textAlign}" valign="${textValign}"${rowTintAttr} style="${borderCss} ${bottomDividerCss} ${cellFont} ${rowTintCss}padding:6px;">${
            finding.owner.trim() ? escapeHtml(finding.owner) : '&nbsp;'
          }</td>
          <td align="${textAlign}" valign="${textValign}"${rowTintAttr} style="${borderCss} ${bottomDividerCss} ${cellFont} ${rowTintCss}padding:6px;">${
            finding.dueDate.trim() ? escapeHtml(finding.dueDate) : '&nbsp;'
          }</td>
          <td align="${imgAlign}" valign="middle"${rowTintAttr} style="${borderCss} ${bottomDividerCss} ${cellFont} ${rowTintCss}padding:5px;">${imagesHtml}</td>
          <td align="${textAlign}" valign="${textValign}"${rowTintAttr} style="${borderCss} ${bottomDividerCss} ${cellFont} ${rowTintCss}padding:6px;">${
            finding.notes.trim() ? escapeHtml(finding.notes) : '&nbsp;'
          }</td>
        </tr>
      `);
    }
  }

  const widths = isOps
    ? { wTotal: 1240, a: 95, b: 115, c: 205, d: 95, e: 95, f: 615, g: 120 }
    : { wTotal: 1140, a: 105, b: 135, c: 220, d: 100, e: 105, f: 520, g: 135 };

  const metaRowHtml = isOps
    ? `
        <tr>
          <td align="center" valign="middle" bgcolor="#F8FAFC" style="${borderCss} ${cellFont} background-color:#F8FAFC; font-weight:bold; padding:5px 6px;">Ngày :</td>
          <td align="center" valign="middle" bgcolor="#F8FAFC" style="${borderCss} ${cellFont} background-color:#F8FAFC; font-weight:bold; padding:5px 6px;">${escapeHtml(formattedDate)}</td>
          <td colspan="2" align="center" valign="middle" bgcolor="#F8FAFC" style="${borderCss} ${cellFont} background-color:#F8FAFC; font-weight:bold; padding:5px 6px;">Nhà máy: ${escapeHtml(factoryLabel)}</td>
          <td colspan="2" align="center" valign="middle" bgcolor="#F8FAFC" style="${borderCss} ${cellFont} background-color:#F8FAFC; font-style:italic; color:#334155; padding:5px 6px;">Tổng hợp: ${totalIssues} hạng mục · ${totalPhotos} ảnh</td>
          <th rowspan="2" align="center" valign="middle" bgcolor="#E2E8F0" style="${borderCss} ${cellFont} background-color:#E2E8F0; font-weight:bold; padding:5px 6px;">Ghi chú</th>
        </tr>
      `
    : `
        <tr>
          <td align="center" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:4px 6px;">Ngày :</td>
          <td align="left" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:4px 6px;">${escapeHtml(formattedDate)}</td>
          <td align="left" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:4px 6px;">Nhà máy: ${escapeHtml(factoryLabel)}</td>
          <td style="${borderCss} ${cellFont} padding:4px 6px;">&nbsp;</td>
          <td style="${borderCss} ${cellFont} padding:4px 6px;">&nbsp;</td>
          <td style="${borderCss} ${cellFont} padding:4px 6px;">&nbsp;</td>
          <th rowspan="2" align="center" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:4px 6px;">Ghi chú</th>
        </tr>
      `;

  const thBgAttr = isOps ? ' bgcolor="#E2E8F0"' : '';
  const thBgCss = isOps ? 'background-color:#E2E8F0; ' : '';

  const tableHtml = `
    <table border="1" cellspacing="0" cellpadding="4" width="${widths.wTotal}" style="border-collapse:collapse; mso-table-lspace:0pt; mso-table-rspace:0pt; ${borderCss} ${cellFont} width:${widths.wTotal}px;">
      <colgroup>
        <col width="${widths.a}" />
        <col width="${widths.b}" />
        <col width="${widths.c}" />
        <col width="${widths.d}" />
        <col width="${widths.e}" />
        <col width="${widths.f}" />
        <col width="${widths.g}" />
      </colgroup>
      <thead>
        <tr>
          <th colspan="7" align="center" valign="middle"${isOps ? ' bgcolor="#F1F5F9"' : ''} style="${borderCss} ${cellFont} ${isOps ? 'background-color:#F1F5F9; ' : ''}font-size:13pt; font-weight:bold; padding:7px 6px;">
            BÁO CÁO KIỂM TRA NHÀ XƯỞNG
          </th>
        </tr>
        ${metaRowHtml}
        <tr>
          <th width="${widths.a}" align="center" valign="middle"${thBgAttr} style="${borderCss} ${cellFont} ${thBgCss}width:${widths.a}px; font-weight:bold; padding:5px 6px;">Phân loại</th>
          <th width="${widths.b}" align="center" valign="middle"${thBgAttr} style="${borderCss} ${cellFont} ${thBgCss}width:${widths.b}px; font-weight:bold; padding:5px 6px;">Khu vực</th>
          <th width="${widths.c}" align="center" valign="middle"${thBgAttr} style="${borderCss} ${cellFont} ${thBgCss}width:${widths.c}px; font-weight:bold; padding:5px 6px;">Chi tiết</th>
          <th width="${widths.d}" align="center" valign="middle"${thBgAttr} style="${borderCss} ${cellFont} ${thBgCss}width:${widths.d}px; font-weight:bold; padding:5px 6px;">Người thực hiện</th>
          <th width="${widths.e}" align="center" valign="middle"${thBgAttr} style="${borderCss} ${cellFont} ${thBgCss}width:${widths.e}px; font-weight:bold; padding:5px 6px;">Ngày hoàn thành</th>
          <th width="${widths.f}" align="center" valign="middle"${thBgAttr} style="${borderCss} ${cellFont} ${thBgCss}width:${widths.f}px; font-weight:bold; padding:5px 6px;">Hình ảnh</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml.join('\n')}
      </tbody>
    </table>
  `;

  const html = `<!DOCTYPE html>
<html xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8" />
<style>
  table { border-collapse: collapse; mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
  td, th { border: 1px solid #000000; mso-border-alt: solid windowtext .5pt; font-family: 'Times New Roman', Times, serif; mso-number-format: "\\@"; }
</style>
</head>
<body><!--StartFragment-->${tableHtml}<!--EndFragment--></body>
</html>`;

  return {
    html,
    plainText: plainLines.join('\n'),
  };
}

function buildSheet2OutlookHtml(draft: InspectionReportDraft): {
  html: string;
  plainText: string;
} {
  const effectiveMode = getEffectiveReportLayoutMode(draft);
  const isModern = effectiveMode === 'dt2_modern';
  const isDt2 = isDt2LayoutMode(effectiveMode);
  const isOps = effectiveMode !== 'classic';
  const cellFont = isModern
    ? `font-family:'Calibri', 'Segoe UI', Arial, sans-serif; font-size:10.5pt; color:#0F172A;`
    : `font-family:'Times New Roman', Times, serif; font-size:${isOps ? '10.5pt' : '11pt'}; color:#000000;`;
  const borderCss = isModern
    ? 'border:1px solid #CBD5E1;'
    : 'border:1px solid #000000;';

  const preparedItems = prepareChecklistItemsForExport(draft.checklist);

  const plainLines: string[] = [
    CHECKLIST_HEADER_TITLE,
    CHECKLIST_HEADER_NOTE,
    ['Phân loại', 'Khu vực', 'Chi tiết', 'Người thực hiện', 'Ngày hoàn thành', 'Hình ảnh', 'Ghi chú'].join(
      '\t',
    ),
  ];

  const rowsHtml =
    preparedItems.length === 0
      ? `
        <tr>
          <td colspan="7" align="center" valign="middle" style="${borderCss} ${cellFont} font-style:italic; color:#64748B; padding:14px;">
            (Chưa chọn hạng mục nào trong "Lỗi khắc phục khi kiểm tra" — tích chọn trong menu hoặc dán ghi chú @)
          </td>
        </tr>
      `
      : preparedItems
          .map(({ item, resolvedCategory, isPreAuditPriority }) => {
            const plainDetails = isPreAuditPriority
              ? `${PRE_AUDIT_BADGE_TEXT} ${item.details.replace(/\r?\n/g, ' ')}`
              : item.details.replace(/\r?\n/g, ' ');
            plainLines.push(
              [
                resolvedCategory || item.category,
                item.area,
                plainDetails,
                item.owner,
                item.dueDate,
                item.imageNote,
                item.notes.replace(/\r?\n/g, ' '),
              ].join('\t'),
            );
            const shortAlign = isOps ? 'center' : 'left';
            const valign = isOps ? 'middle' : 'top';
            const catColor = getCategoryColorStyle(resolvedCategory || item.category);
            const catHasColor = (isOps || isModern) && Boolean((resolvedCategory || item.category).trim());
            const rowBgAttr = isPreAuditPriority ? ' bgcolor="#FFF1F2"' : '';
            const rowBgCss = isPreAuditPriority ? 'background-color:#FFF1F2; ' : '';
            const detailsHtml = isPreAuditPriority
              ? `<strong style="color:#B91C1C;">${PRE_AUDIT_BADGE_TEXT}</strong> ${escapeHtml(item.details)}`
              : item.details.trim()
                ? escapeHtml(item.details)
                : '&nbsp;';

            return `
              <tr>
                <td align="${shortAlign}" valign="${valign}"${catHasColor ? ` bgcolor="${catColor.bgHex}"` : rowBgAttr} style="${borderCss} ${cellFont} ${catHasColor ? `background-color:${catColor.bgHex}; color:${catColor.textHex}; ` : rowBgCss}font-weight:bold; padding:5px 6px;">${
                  item.category.trim() ? escapeHtml(item.category) : resolvedCategory ? escapeHtml(resolvedCategory) : '&nbsp;'
                }</td>
                <td align="${shortAlign}" valign="${valign}"${rowBgAttr} style="${borderCss} ${cellFont} ${rowBgCss}padding:5px 6px;">${
                  item.area.trim() ? escapeHtml(item.area) : '&nbsp;'
                }</td>
                <td align="left" valign="${valign}"${rowBgAttr} style="${borderCss} ${cellFont} ${rowBgCss}padding:5px 6px;">${detailsHtml}</td>
                <td align="${shortAlign}" valign="${valign}"${rowBgAttr} style="${borderCss} ${cellFont} ${rowBgCss}padding:5px 6px;">${
                  item.owner.trim() ? escapeHtml(item.owner) : '&nbsp;'
                }</td>
                <td align="${shortAlign}" valign="${valign}"${rowBgAttr} style="${borderCss} ${cellFont} ${rowBgCss}padding:5px 6px;">${
                  item.dueDate.trim() ? escapeHtml(item.dueDate) : '&nbsp;'
                }</td>
                <td align="left" valign="${valign}"${rowBgAttr} style="${borderCss} ${cellFont} ${rowBgCss}padding:5px 6px;">${
                  item.imageNote.trim() ? escapeHtml(item.imageNote) : '&nbsp;'
                }</td>
                <td align="${shortAlign}" valign="${valign}"${rowBgAttr} style="${borderCss} ${cellFont} ${rowBgCss}padding:5px 6px;">${
                  item.notes.trim() ? escapeHtml(item.notes) : '&nbsp;'
                }</td>
              </tr>
            `;
          })
          .join('\n');

  const bannerBg = isModern ? '#0F172A' : isDt2 ? '#F3F4F6' : '#FFF200';
  const bannerText = isModern ? '#FFFFFF' : '#000000';
  const thBgAttr = isModern
    ? ' bgcolor="#334155"'
    : isDt2
      ? ' bgcolor="#E5E7EB"'
      : isOps
        ? ' bgcolor="#E2E8F0"'
        : '';
  const thBgCss = isModern
    ? 'background-color:#334155; color:#FFFFFF; '
    : isDt2
      ? 'background-color:#E5E7EB; '
      : isOps
        ? 'background-color:#E2E8F0; '
        : '';

  const tableHtml = `
    <table border="1" cellspacing="0" cellpadding="4" width="1080" style="border-collapse:collapse; mso-table-lspace:0pt; mso-table-rspace:0pt; ${borderCss} ${cellFont} width:1080px;">
      <thead>
        <tr>
          <td colspan="7" align="left" valign="middle" bgcolor="${bannerBg}" style="${borderCss} ${cellFont} background-color:${bannerBg}; color:${bannerText}; padding:7px 8px;">
            <strong>${escapeHtml(CHECKLIST_HEADER_TITLE)}</strong><br/>
            <span style="font-size:9.5pt;">${escapeHtml(CHECKLIST_HEADER_NOTE)}</span>
          </td>
        </tr>
        <tr>
          <th align="center" valign="middle"${thBgAttr} style="${borderCss} ${cellFont} ${thBgCss}font-weight:bold; padding:5px 6px;">Phân loại</th>
          <th align="center" valign="middle"${thBgAttr} style="${borderCss} ${cellFont} ${thBgCss}font-weight:bold; padding:5px 6px;">Khu vực</th>
          <th align="center" valign="middle"${thBgAttr} style="${borderCss} ${cellFont} ${thBgCss}font-weight:bold; padding:5px 6px;">Chi tiết</th>
          <th align="center" valign="middle"${thBgAttr} style="${borderCss} ${cellFont} ${thBgCss}font-weight:bold; padding:5px 6px;">Người thực hiện</th>
          <th align="center" valign="middle"${thBgAttr} style="${borderCss} ${cellFont} ${thBgCss}font-weight:bold; padding:5px 6px;">Ngày hoàn thành</th>
          <th align="center" valign="middle"${thBgAttr} style="${borderCss} ${cellFont} ${thBgCss}font-weight:bold; padding:5px 6px;">Hình ảnh</th>
          <th align="center" valign="middle"${thBgAttr} style="${borderCss} ${cellFont} ${thBgCss}font-weight:bold; padding:5px 6px;">Ghi chú</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;

  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8" /><style>td, th { mso-number-format: "\\@"; }</style></head>
<body><!--StartFragment-->${tableHtml}<!--EndFragment--></body>
</html>`;

  return { html, plainText: plainLines.join('\n') };
}

function legacyCopyHtmlContainer(html: string): boolean {
  const container = document.createElement('div');
  container.innerHTML = html;
  container.style.position = 'fixed';
  container.style.left = '-99999px';
  container.style.top = '0';
  container.style.background = '#ffffff';
  document.body.appendChild(container);

  const selection = window.getSelection();
  if (!selection) {
    document.body.removeChild(container);
    return false;
  }

  const range = document.createRange();
  range.selectNodeContents(container);
  selection.removeAllRanges();
  selection.addRange(range);

  let copied = false;
  try {
    copied = document.execCommand('copy');
  } finally {
    selection.removeAllRanges();
    document.body.removeChild(container);
  }
  return copied;
}

function buildDt2SummaryOutlookHtml(draft: InspectionReportDraft): {
  html: string;
  plainText: string;
} {
  const effectiveMode = getEffectiveReportLayoutMode(draft);
  const isModern = effectiveMode === 'dt2_modern';
  const orientation = getEffectiveDt2PhotoOrientation(draft);
  const formattedDate = formatIsoToDdMmYyyy(draft.inspectionDateIso);
  const factoryLabel = getFactoryOption(draft.factoryId).label;
  const flattened = flattenDraftFindingsForDt2(draft, isModern ? 7 : 6);
  const totalPhotos = flattened.reduce((s, item) => s + item.row.images.length, 0);
  const cellFont = isModern
    ? `font-family:'Calibri', 'Segoe UI', Arial, sans-serif; font-size:10.5pt; color:#0F172A;`
    : `font-family:'Times New Roman', Times, serif; font-size:10.5pt; color:#000000;`;
  const borderCss = isModern
    ? 'border:1px solid #CBD5E1; mso-border-alt:solid #CBD5E1 .5pt;'
    : 'border:1px solid #000000; mso-border-alt:solid windowtext .5pt;';

  const plainLines: string[] = [
    isModern
      ? `HỒ SƠ KIỂM TRA TUÂN THỦ NHÀ XƯỞNG · ${factoryLabel.toUpperCase()}`
      : 'BÁO CÁO KIỂM TRA NHÀ XƯỞNG — BẢNG TÓM TẮT',
    `Ngày: ${formattedDate}\tNhà máy: ${factoryLabel}\tTổng hợp: ${flattened.length} hạng mục · ${totalPhotos} ảnh`,
    ['Mã', 'Khu vực', 'Phân loại', 'Miêu tả', 'Ảnh', 'Ghi chú'].join('\t'),
  ];

  const zoneCounts = new Map<string, number>();
  for (const it of flattened) {
    zoneCounts.set(it.zoneGroup.id, (zoneCounts.get(it.zoneGroup.id) ?? 0) + 1);
  }

  const useGroupByArea = draft.groupByAreaInExport ?? true;
  let globalIdx = 0;
  const rowsHtml: string[] = [];

  for (const section of draft.sections) {
    const secTitle = section.title.trim() || 'HẠNG MỤC MỚI';
    plainLines.push(secTitle);
    const secBg = isModern ? '#F1F5F9' : '#E5E7EB';
    rowsHtml.push(`
      <tr>
        <td colspan="6" align="left" valign="middle" bgcolor="${secBg}" style="${borderCss} ${cellFont} background-color:${secBg}; font-weight:bold; padding:5px 8px;">${isModern ? `▸ ${escapeHtml(secTitle.toUpperCase())}` : escapeHtml(secTitle)}</td>
      </tr>
    `);
    const renderRows = getSectionRowsForRender(section.rows, useGroupByArea);
    if (renderRows.length === 0) {
      rowsHtml.push(`
        <tr>
          <td colspan="6" align="center" valign="middle" style="${borderCss} ${cellFont} font-style:italic; padding:8px;">(Chưa có hạng mục nào trong mục này)</td>
        </tr>
      `);
      continue;
    }
    const areaSpans = computeDt2AreaMergeSpans(renderRows);
    for (let idx = 0; idx < renderRows.length; idx += 1) {
      const r = renderRows[idx];
      const spanInfo = areaSpans[idx];
      const item = flattened[globalIdx];
      globalIdx += 1;
      const zoneStyle = getZoneGroupVisualStyle(item.zoneGroup.id);
      const catStyle = getCategoryColorStyle(r.category);
      const hasArea = Boolean(r.area.trim());
      const hasCat = Boolean(r.category.trim());
      const checkboxPlain = '☐ Đã hoàn thành     ☐ Chưa hoàn thành';
      const checkboxHtml =
        `<span style="font-family:'Segoe UI Symbol', Arial, sans-serif; font-size:15pt; line-height:1; vertical-align:middle;">&#9744;</span> <strong>Đã hoàn thành</strong> &nbsp;&nbsp;&nbsp; ` +
        `<span style="font-family:'Segoe UI Symbol', Arial, sans-serif; font-size:15pt; line-height:1; vertical-align:middle;">&#9744;</span> <strong>Chưa hoàn thành</strong>`;
      const statusHtml = r.notes.trim()
        ? `${checkboxHtml}<br/>Ghi chú: ${escapeHtml(r.notes)}`
        : `${checkboxHtml}<br/>&nbsp;`;

      plainLines.push(
        [
          item.code,
          r.area,
          r.category,
          r.details.replace(/\r?\n/g, ' '),
          `Trang ${item.sheet2Page}`,
          r.notes.trim() ? `${checkboxPlain} | Ghi chú: ${r.notes.replace(/\r?\n/g, ' ')}` : checkboxPlain,
        ].join('\t'),
      );

      const areaTd =
        spanInfo.areaSpan > 0
          ? `<td rowspan="${spanInfo.areaSpan}" align="center" valign="middle"${hasArea ? ` bgcolor="${zoneStyle.bgHex}"` : ''} style="${borderCss} ${cellFont} ${hasArea ? `background-color:${zoneStyle.bgHex}; color:${zoneStyle.textHex}; ` : ''}font-weight:bold; padding:5px 6px;">${hasArea ? escapeHtml(r.area) : '&nbsp;'}</td>`
          : '';

      rowsHtml.push(`
        <tr style="height:52px;">
          <td align="center" valign="top" style="${borderCss} ${cellFont} font-weight:bold; padding:6px;">${escapeHtml(item.code)}</td>
          ${areaTd}
          <td align="center" valign="top"${isModern && hasCat ? ` bgcolor="${catStyle.bgHex}"` : ''} style="${borderCss} ${cellFont} ${isModern && hasCat ? `background-color:${catStyle.bgHex}; color:${catStyle.textHex}; font-weight:bold; ` : ''}padding:6px;">${hasCat ? escapeHtml(r.category) : '&nbsp;'}</td>
          <td align="left" valign="top" style="${borderCss} ${cellFont} padding:6px;">${r.details.trim() ? escapeHtml(r.details) : '&nbsp;'}</td>
          <td align="center" valign="top" style="${borderCss} ${cellFont} ${isModern ? 'color:#1D4ED8; font-weight:bold; ' : 'font-weight:bold; '}padding:6px;">Trang ${item.sheet2Page}</td>
          <td align="left" valign="top" style="${borderCss} ${cellFont} padding:6px 8px 16px 8px;">${statusHtml}</td>
        </tr>
      `);
    }
  }

  const legendCells = ALL_SEMANTIC_ZONE_GROUPS.map((grp) => {
    const zs = getZoneGroupVisualStyle(grp.id);
    const cnt = zoneCounts.get(grp.id) ?? 0;
    return `<span style="display:inline-block; background-color:${zs.bgHex}; color:${zs.textHex}; border:1px solid ${zs.accentHex}; padding:2px 6px; margin-right:6px; font-weight:bold; font-size:9.5pt;">${escapeHtml(grp.shortLabel)}: ${cnt}</span>`;
  }).join(' ');

  const thBg = isModern ? '#334155' : '#F3F4F6';
  const thText = isModern ? '#FFFFFF' : '#000000';
  const titleBg = isModern ? '#0F172A' : '#F3F4F6';
  const titleText = isModern ? '#FFFFFF' : '#000000';
  const metaBg = isModern ? '#1E293B' : '#FFFFFF';
  const metaText = isModern ? '#E2E8F0' : '#000000';

  const tableHtml = `
    <table border="1" cellspacing="0" cellpadding="4" width="1120" style="border-collapse:collapse; mso-table-lspace:0pt; mso-table-rspace:0pt; ${borderCss} ${cellFont} width:1120px;">
      <colgroup>
        <col width="60" />
        <col width="155" />
        <col width="110" />
        <col width="330" />
        <col width="75" />
        <col width="390" />
      </colgroup>
      <thead>
        <tr>
          <th colspan="6" align="${isModern ? 'left' : 'center'}" valign="middle" bgcolor="${titleBg}" style="${borderCss} ${cellFont} background-color:${titleBg}; color:${titleText}; font-size:13pt; font-weight:bold; padding:8px;">${isModern ? `HỒ SƠ KIỂM TRA TUÂN THỦ NHÀ XƯỞNG · ${escapeHtml(factoryLabel.toUpperCase())}` : 'BÁO CÁO KIỂM TRA NHÀ XƯỞNG — BẢNG TÓM TẮT'}</th>
        </tr>
        <tr>
          <td colspan="6" align="left" valign="middle" bgcolor="${metaBg}" style="${borderCss} ${cellFont} background-color:${metaBg}; color:${metaText}; padding:5px 8px;"><strong>Ngày:</strong> ${escapeHtml(formattedDate)} &nbsp;|&nbsp; <strong>Nhà máy:</strong> ${escapeHtml(factoryLabel)} &nbsp;|&nbsp; <strong>Khổ ảnh:</strong> ${orientation === 'portrait' ? 'A4 Dọc' : 'A4 Ngang'} &nbsp;|&nbsp; Tổng hợp: ${flattened.length} hạng mục · ${totalPhotos} ảnh</td>
        </tr>
        <tr>
          <td colspan="6" align="left" valign="middle" bgcolor="#F8FAFC" style="${borderCss} ${cellFont} background-color:#F8FAFC; padding:5px 8px;">${legendCells}</td>
        </tr>
        <tr>
          <th align="center" valign="middle" bgcolor="${thBg}" style="${borderCss} ${cellFont} background-color:${thBg}; color:${thText}; font-weight:bold; padding:5px 6px;">Mã</th>
          <th align="center" valign="middle" bgcolor="${thBg}" style="${borderCss} ${cellFont} background-color:${thBg}; color:${thText}; font-weight:bold; padding:5px 6px;">Khu vực</th>
          <th align="center" valign="middle" bgcolor="${thBg}" style="${borderCss} ${cellFont} background-color:${thBg}; color:${thText}; font-weight:bold; padding:5px 6px;">Phân loại</th>
          <th align="center" valign="middle" bgcolor="${thBg}" style="${borderCss} ${cellFont} background-color:${thBg}; color:${thText}; font-weight:bold; padding:5px 6px;">Miêu tả</th>
          <th align="center" valign="middle" bgcolor="${thBg}" style="${borderCss} ${cellFont} background-color:${thBg}; color:${thText}; font-weight:bold; padding:5px 6px;">Ảnh</th>
          <th align="center" valign="middle" bgcolor="${thBg}" style="${borderCss} ${cellFont} background-color:${thBg}; color:${thText}; font-weight:bold; padding:5px 6px;">Ghi chú</th>
        </tr>
      </thead>
      <tbody>${rowsHtml.join('\n')}</tbody>
    </table>
  `;

  return {
    html: `<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8" /><style>td, th { mso-number-format: "\\@"; }</style></head><body><!--StartFragment-->${tableHtml}<!--EndFragment--></body></html>`,
    plainText: plainLines.join('\n'),
  };
}

async function buildDt2CardsOutlookHtml(draft: InspectionReportDraft): Promise<{
  html: string;
  plainText: string;
}> {
  const effectiveMode = getEffectiveReportLayoutMode(draft);
  const isModern = effectiveMode === 'dt2_modern';
  const orientation = getEffectiveDt2PhotoOrientation(draft);
  const isPortrait = orientation === 'portrait';
  const useInkSaver = Boolean(draft.dt2InkSaverImages);
  const formattedDate = formatIsoToDdMmYyyy(draft.inspectionDateIso);
  const flattened = flattenDraftFindingsForDt2(draft, isModern ? 7 : 6);
  const ordered = orderDt2FindingsForSheet2(flattened);
  const cellFont = isModern
    ? `font-family:'Calibri', 'Segoe UI', Arial, sans-serif; font-size:10.5pt; color:#0F172A;`
    : `font-family:'Times New Roman', Times, serif; font-size:10.5pt; color:#000000;`;
  const borderCss = isModern
    ? 'border:1px solid #CBD5E1; mso-border-alt:solid #CBD5E1 .5pt;'
    : 'border:1px solid #000000; mso-border-alt:solid windowtext .5pt;';

  const tableWidth = isPortrait ? 760 : 920;
  const maxSlotImgWTotal = tableWidth - 40;
  const maxSlotImgH = isPortrait ? 480 : 380;

  const plainLines: string[] = [];
  const cardsHtml: string[] = [];

  for (const item of ordered) {
    const zoneStyle = getZoneGroupVisualStyle(item.zoneGroup.id);
    const catStyle = getCategoryColorStyle(item.row.category);
    plainLines.push(
      `Mã ${item.code} | Trang ${item.sheet2Page}/${ordered.length} | ${item.row.area} | ${item.row.category} | ${item.row.details.replace(/\r?\n/g, ' ')}`,
    );
    let imagesHtml = '<div style="padding:40px; color:#64748b; font-style:italic;">(Không có ảnh đính kèm)</div>';
    const imgs = item.row.images.slice(0, 3);
    if (imgs.length > 0) {
      const slotMaxW = Math.floor((maxSlotImgWTotal - 8 * (imgs.length - 1)) / imgs.length);
      const prepared = (
        await Promise.all(
          imgs.map((im) => prepareEmailImage(im, slotMaxW, maxSlotImgH, useInkSaver).catch(() => null)),
        )
      ).filter((im): im is SizedEmailImage => Boolean(im && im.dataUrl));
      const cells = prepared
        .map(
          (im, i) => `
            <td valign="middle" align="center" style="border:none; padding:0 ${i < prepared.length - 1 ? 8 : 0}px 0 0;">
              <img src="${im.dataUrl}" width="${im.width}" height="${im.height}" alt="Ảnh ${i + 1}" style="display:block; width:${im.width}px; height:${im.height}px; border:0;" />
            </td>
          `,
        )
        .join('');
      imagesHtml = `<table border="0" cellspacing="0" cellpadding="0" align="center" style="margin:0 auto; border-collapse:collapse; border:none;"><tr>${cells}</tr></table>`;
    }

    const cardCheckboxHtml =
      `<span style="font-family:'Segoe UI Symbol', Arial, sans-serif; font-size:17pt; line-height:1; vertical-align:middle;">&#9744;</span> <strong>Đã hoàn thành</strong> &nbsp;&nbsp;&nbsp;&nbsp; ` +
      `<span style="font-family:'Segoe UI Symbol', Arial, sans-serif; font-size:17pt; line-height:1; vertical-align:middle;">&#9744;</span> <strong>Chưa hoàn thành</strong> &nbsp;&nbsp;|&nbsp;&nbsp; <strong>Ghi chú:</strong>`;

    if (isModern) {
      cardsHtml.push(`
        <table border="1" cellspacing="0" cellpadding="6" width="${tableWidth}" style="border-collapse:collapse; mso-table-lspace:0pt; mso-table-rspace:0pt; ${borderCss} ${cellFont} width:${tableWidth}px; margin-bottom:18px;">
          <tr>
            <td width="95" align="center" valign="middle" bgcolor="#0F172A" style="${borderCss} ${cellFont} background-color:#0F172A; color:#FFFFFF; font-weight:bold; font-size:11pt;">MÃ ${escapeHtml(item.code)}</td>
            <td colspan="3" align="left" valign="middle" bgcolor="${zoneStyle.accentHex}" style="${borderCss} ${cellFont} background-color:${zoneStyle.accentHex}; color:#FFFFFF; font-weight:bold; font-size:11.5pt;">KHU VỰC: ${escapeHtml((item.row.area || '—').toUpperCase())} · ${escapeHtml(item.zoneGroup.shortLabel)}</td>
            <td width="145" align="center" valign="middle" bgcolor="#0F172A" style="${borderCss} ${cellFont} background-color:#0F172A; color:#FFFFFF; font-weight:bold; font-size:12pt;">TRANG ${item.sheet2Page} / ${ordered.length}</td>
          </tr>
          <tr>
            <td colspan="2" align="left" valign="middle" bgcolor="${catStyle.bgHex}" style="${borderCss} ${cellFont} background-color:${catStyle.bgHex}; color:${catStyle.textHex}; font-weight:bold;">Phân loại: ${escapeHtml(item.row.category || '—')}</td>
            <td colspan="2" align="left" valign="middle" bgcolor="${zoneStyle.softTintHex}" style="${borderCss} ${cellFont} background-color:${zoneStyle.softTintHex}; font-weight:bold;">Mục: ${escapeHtml(item.sectionTitle)}</td>
            <td align="center" valign="middle" bgcolor="${zoneStyle.softTintHex}" style="${borderCss} ${cellFont} background-color:${zoneStyle.softTintHex}; font-weight:bold;">Ngày: ${escapeHtml(formattedDate)}</td>
          </tr>
          <tr>
            <td colspan="5" align="left" valign="middle" bgcolor="#F8FAFC" style="${borderCss} ${cellFont} background-color:#F8FAFC; font-size:11.5pt; padding:8px;"><strong style="color:${zoneStyle.accentHex};">MIÊU TẢ:</strong> <strong>${escapeHtml(item.row.details || '—')}</strong></td>
          </tr>
          <tr>
            <td colspan="5" align="center" valign="middle" bgcolor="#FFFFFF" style="${borderCss} ${cellFont} background-color:#FFFFFF; padding:12px;">${imagesHtml}</td>
          </tr>
          <tr>
            <td colspan="5" align="left" valign="top" bgcolor="#F8FAFC" style="${borderCss} ${cellFont} background-color:#F8FAFC; padding:12px 12px 34px 12px;">${cardCheckboxHtml} ${escapeHtml(item.row.notes || '')}</td>
          </tr>
        </table>
      `);
    } else {
      cardsHtml.push(`
        <table border="1" cellspacing="0" cellpadding="6" width="${tableWidth}" style="border-collapse:collapse; mso-table-lspace:0pt; mso-table-rspace:0pt; ${borderCss} ${cellFont} width:${tableWidth}px; margin-bottom:18px;">
          <tr>
            <td width="95" align="center" valign="middle" bgcolor="#E5E7EB" style="${borderCss} ${cellFont} background-color:#E5E7EB; font-weight:bold; font-size:11.5pt;">Mã ${escapeHtml(item.code)}</td>
            <td width="160" align="left" valign="middle" bgcolor="#F3F4F6" style="${borderCss} ${cellFont} background-color:#F3F4F6; font-weight:bold;">Mục: ${escapeHtml(item.sectionTitle)}</td>
            <td align="left" valign="middle" bgcolor="${zoneStyle.bgHex}" style="${borderCss} ${cellFont} background-color:${zoneStyle.bgHex}; color:${zoneStyle.textHex}; font-weight:bold;">KHU VỰC: ${escapeHtml(item.row.area || '—')}</td>
            <td width="170" align="center" valign="middle" bgcolor="#F3F4F6" style="${borderCss} ${cellFont} background-color:#F3F4F6; font-weight:bold;">${escapeHtml(item.row.category || '—')} · ${escapeHtml(formattedDate)}</td>
            <td width="135" align="center" valign="middle" bgcolor="#E5E7EB" style="${borderCss} ${cellFont} background-color:#E5E7EB; font-weight:bold; font-size:12pt;">Trang ${item.sheet2Page} / ${ordered.length}</td>
          </tr>
          <tr>
            <td colspan="5" align="left" valign="middle" style="${borderCss} ${cellFont} font-size:11.5pt; padding:8px;"><strong>MIÊU TẢ:</strong> ${escapeHtml(item.row.details || '—')}</td>
          </tr>
          <tr>
            <td colspan="5" align="center" valign="middle" style="${borderCss} ${cellFont} padding:12px;">${imagesHtml}</td>
          </tr>
          <tr>
            <td colspan="5" align="left" valign="top" style="${borderCss} ${cellFont} padding:12px 12px 34px 12px;">${cardCheckboxHtml} ${escapeHtml(item.row.notes || '')}</td>
          </tr>
        </table>
      `);
    }
  }

  return {
    html: `<!DOCTYPE html><html xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8" /><style>td, th { mso-number-format: "\\@"; }</style></head><body><!--StartFragment-->${cardsHtml.join('\n')}<!--EndFragment--></body></html>`,
    plainText: plainLines.join('\n'),
  };
}

export async function copyReportHtmlToClipboard(
  draft: InspectionReportDraft,
  sheet: 'sheet1' | 'sheet2' | 'sheet3' = 'sheet1',
): Promise<void> {
  const effectiveMode = getEffectiveReportLayoutMode(draft);
  let payload: { html: string; plainText: string };

  if (isDt2LayoutMode(effectiveMode)) {
    if (sheet === 'sheet1') {
      payload = buildDt2SummaryOutlookHtml(draft);
    } else if (sheet === 'sheet2') {
      payload = await buildDt2CardsOutlookHtml(draft);
    } else {
      payload = buildSheet2OutlookHtml(draft);
    }
  } else {
    payload =
      sheet === 'sheet1'
        ? await buildSheet1OutlookHtml(draft)
        : buildSheet2OutlookHtml(draft);
  }

  const { html, plainText } = payload;

  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      const item = new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plainText], { type: 'text/plain' }),
      });
      await navigator.clipboard.write([item]);
      return;
    } catch {
      // Fall through to selection execCommand copy
    }
  }

  const ok = legacyCopyHtmlContainer(html);
  if (!ok) {
    throw new Error('Chưa chép được bảng. Vui lòng thử lại bằng Chrome hoặc Edge.');
  }
}
