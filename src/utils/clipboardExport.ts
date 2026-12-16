import { CHECKLIST_HEADER_NOTE, CHECKLIST_HEADER_TITLE } from '../data/checklistDefaults';
import { getEffectiveReportLayoutMode, getFactoryOption } from '../data/presets';
import { CroppedImage, InspectionReportDraft, ReportLayoutMode } from '../types/report';
import { formatIsoToDdMmYyyy } from './dateHelpers';
import { flattenDraftFindingsForDt2 } from './dt2FieldExport';
import { loadImageElement } from './imageHelpers';
import { computeSectionMergeSpans, getSectionRowsForRender } from './mergeHelpers';
import { getAreaBandColorStyle, getCategoryColorStyle } from './reportColors';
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
  td, th { border: 1px solid #000000; mso-border-alt: solid windowtext .5pt; font-family: 'Times New Roman', Times, serif; }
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
  const isOps = effectiveMode !== 'classic';
  const cellFont = `font-family:'Times New Roman', Times, serif; font-size:${isOps ? '10.5pt' : '11pt'}; color:#000000;`;
  const borderCss = 'border:1px solid #000000;';

  const plainLines: string[] = [
    CHECKLIST_HEADER_TITLE,
    CHECKLIST_HEADER_NOTE,
    ['Phân loại', 'Khu vực', 'Chi tiết', 'Người thực hiện', 'Ngày hoàn thành', 'Hình ảnh', 'Ghi chú'].join(
      '\t',
    ),
  ];

  const rowsHtml = draft.checklist
    .map((item) => {
      plainLines.push(
        [
          item.category,
          item.area,
          item.details.replace(/\r?\n/g, ' '),
          item.owner,
          item.dueDate,
          item.imageNote,
          item.notes.replace(/\r?\n/g, ' '),
        ].join('\t'),
      );
      const shortAlign = isOps ? 'center' : 'left';
      const valign = isOps ? 'middle' : 'top';
      const catColor = getCategoryColorStyle(item.category);
      const catHasColor = isOps && Boolean(item.category.trim());
      return `
        <tr>
          <td align="${shortAlign}" valign="${valign}"${catHasColor ? ` bgcolor="${catColor.bgHex}"` : ''} style="${borderCss} ${cellFont} ${catHasColor ? `background-color:${catColor.bgHex}; color:${catColor.textHex}; ` : ''}font-weight:bold; padding:5px 6px;">${
            item.category.trim() ? escapeHtml(item.category) : '&nbsp;'
          }</td>
          <td align="${shortAlign}" valign="${valign}" style="${borderCss} ${cellFont} padding:5px 6px;">${
            item.area.trim() ? escapeHtml(item.area) : '&nbsp;'
          }</td>
          <td align="left" valign="${valign}" style="${borderCss} ${cellFont} padding:5px 6px;">${
            item.details.trim() ? escapeHtml(item.details) : '&nbsp;'
          }</td>
          <td align="${shortAlign}" valign="${valign}" style="${borderCss} ${cellFont} padding:5px 6px;">${
            item.owner.trim() ? escapeHtml(item.owner) : '&nbsp;'
          }</td>
          <td align="${shortAlign}" valign="${valign}" style="${borderCss} ${cellFont} padding:5px 6px;">${
            item.dueDate.trim() ? escapeHtml(item.dueDate) : '&nbsp;'
          }</td>
          <td align="left" valign="${valign}" style="${borderCss} ${cellFont} padding:5px 6px;">${
            item.imageNote.trim() ? escapeHtml(item.imageNote) : '&nbsp;'
          }</td>
          <td align="${shortAlign}" valign="${valign}" style="${borderCss} ${cellFont} padding:5px 6px;">${
            item.notes.trim() ? escapeHtml(item.notes) : '&nbsp;'
          }</td>
        </tr>
      `;
    })
    .join('\n');

  const thBgAttr = isOps ? ' bgcolor="#E2E8F0"' : '';
  const thBgCss = isOps ? 'background-color:#E2E8F0; ' : '';

  const tableHtml = `
    <table border="1" cellspacing="0" cellpadding="4" width="1080" style="border-collapse:collapse; mso-table-lspace:0pt; mso-table-rspace:0pt; ${borderCss} ${cellFont} width:1080px;">
      <thead>
        <tr>
          <td colspan="7" align="left" valign="middle" bgcolor="#FFF200" style="${borderCss} ${cellFont} background-color:#FFF200; padding:6px;">
            <strong>${escapeHtml(CHECKLIST_HEADER_TITLE)}</strong><br/>
            ${escapeHtml(CHECKLIST_HEADER_NOTE)}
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
<head><meta charset="utf-8" /></head>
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
  const formattedDate = formatIsoToDdMmYyyy(draft.inspectionDateIso);
  const factoryLabel = getFactoryOption(draft.factoryId).label;
  const flattened = flattenDraftFindingsForDt2(draft);
  const totalPhotos = flattened.reduce((s, item) => s + item.row.images.length, 0);
  const cellFont = `font-family:'Times New Roman', Times, serif; font-size:10.5pt; color:#000000;`;
  const borderCss = 'border:1px solid #000000; mso-border-alt:solid windowtext .5pt;';

  const plainLines: string[] = [
    'BÁO CÁO KIỂM TRA NHÀ XƯỞNG — BẢNG TÓM TẮT HIỆN TRƯỜNG',
    `Ngày: ${formattedDate}\tNhà máy: ${factoryLabel}\tTổng: ${flattened.length} vấn đề · ${totalPhotos} ảnh`,
    ['Mã', 'Khu vực', 'Phân loại', 'Chi tiết', 'Người thực hiện', 'Ngày hoàn thành', 'Số ảnh', 'Ghi chú'].join('\t'),
  ];

  const useGroupByArea = draft.groupByAreaInExport ?? true;
  let globalIdx = 0;
  const rowsHtml: string[] = [];

  for (const section of draft.sections) {
    const secTitle = section.title.trim() || 'LỖI MỚI';
    plainLines.push(secTitle);
    rowsHtml.push(`
      <tr>
        <td colspan="8" align="left" valign="middle" bgcolor="#E5E7EB" style="${borderCss} ${cellFont} background-color:#E5E7EB; font-weight:bold; padding:5px 8px;">${escapeHtml(secTitle)}</td>
      </tr>
    `);
    const renderRows = getSectionRowsForRender(section.rows, useGroupByArea);
    if (renderRows.length === 0) {
      rowsHtml.push(`
        <tr>
          <td colspan="8" align="center" valign="middle" style="${borderCss} ${cellFont} font-style:italic; padding:8px;">(Chưa có dòng lỗi nào trong mục này)</td>
        </tr>
      `);
      continue;
    }
    for (const r of renderRows) {
      const item = flattened[globalIdx];
      globalIdx += 1;
      plainLines.push(
        [
          item.code,
          r.area,
          r.category,
          r.details.replace(/\r?\n/g, ' '),
          r.owner,
          r.dueDate,
          `${r.images.length} ảnh`,
          r.notes.replace(/\r?\n/g, ' '),
        ].join('\t'),
      );
      rowsHtml.push(`
        <tr>
          <td align="center" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:5px 6px;">${escapeHtml(item.code)}</td>
          <td align="center" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:5px 6px;">${r.area.trim() ? escapeHtml(r.area) : '&nbsp;'}</td>
          <td align="center" valign="middle" style="${borderCss} ${cellFont} padding:5px 6px;">${r.category.trim() ? escapeHtml(r.category) : '&nbsp;'}</td>
          <td align="left" valign="middle" style="${borderCss} ${cellFont} padding:5px 6px;">${r.details.trim() ? escapeHtml(r.details) : '&nbsp;'}</td>
          <td align="center" valign="middle" style="${borderCss} ${cellFont} padding:5px 6px;">${r.owner.trim() ? escapeHtml(r.owner) : '&nbsp;'}</td>
          <td align="center" valign="middle" style="${borderCss} ${cellFont} padding:5px 6px;">${r.dueDate.trim() ? escapeHtml(r.dueDate) : '&nbsp;'}</td>
          <td align="center" valign="middle" style="${borderCss} ${cellFont} padding:5px 6px;">Trang ${item.index} (${r.images.length} ảnh)</td>
          <td align="left" valign="middle" style="${borderCss} ${cellFont} padding:5px 6px;">${r.notes.trim() ? escapeHtml(r.notes) : '[  ] Đạt | [  ] Chưa'}</td>
        </tr>
      `);
    }
  }

  const tableHtml = `
    <table border="1" cellspacing="0" cellpadding="4" width="1120" style="border-collapse:collapse; mso-table-lspace:0pt; mso-table-rspace:0pt; ${borderCss} ${cellFont} width:1120px;">
      <thead>
        <tr>
          <th colspan="8" align="center" valign="middle" bgcolor="#F3F4F6" style="${borderCss} ${cellFont} background-color:#F3F4F6; font-size:13pt; font-weight:bold; padding:7px 6px;">BÁO CÁO KIỂM TRA NHÀ XƯỞNG — BẢNG TÓM TẮT HIỆN TRƯỜNG</th>
        </tr>
        <tr>
          <td colspan="8" align="left" valign="middle" style="${borderCss} ${cellFont} padding:5px 8px;"><strong>Ngày:</strong> ${escapeHtml(formattedDate)} &nbsp;|&nbsp; <strong>Nhà máy:</strong> ${escapeHtml(factoryLabel)} &nbsp;|&nbsp; Tổng hợp: ${flattened.length} vấn đề · ${totalPhotos} ảnh</td>
        </tr>
        <tr>
          <th align="center" valign="middle" bgcolor="#F3F4F6" style="${borderCss} ${cellFont} background-color:#F3F4F6; font-weight:bold; padding:5px 6px;">Mã</th>
          <th align="center" valign="middle" bgcolor="#F3F4F6" style="${borderCss} ${cellFont} background-color:#F3F4F6; font-weight:bold; padding:5px 6px;">Khu vực</th>
          <th align="center" valign="middle" bgcolor="#F3F4F6" style="${borderCss} ${cellFont} background-color:#F3F4F6; font-weight:bold; padding:5px 6px;">Phân loại</th>
          <th align="center" valign="middle" bgcolor="#F3F4F6" style="${borderCss} ${cellFont} background-color:#F3F4F6; font-weight:bold; padding:5px 6px;">Chi tiết</th>
          <th align="center" valign="middle" bgcolor="#F3F4F6" style="${borderCss} ${cellFont} background-color:#F3F4F6; font-weight:bold; padding:5px 6px;">Người thực hiện</th>
          <th align="center" valign="middle" bgcolor="#F3F4F6" style="${borderCss} ${cellFont} background-color:#F3F4F6; font-weight:bold; padding:5px 6px;">Ngày hoàn thành</th>
          <th align="center" valign="middle" bgcolor="#F3F4F6" style="${borderCss} ${cellFont} background-color:#F3F4F6; font-weight:bold; padding:5px 6px;">Trang ảnh</th>
          <th align="center" valign="middle" bgcolor="#F3F4F6" style="${borderCss} ${cellFont} background-color:#F3F4F6; font-weight:bold; padding:5px 6px;">Kiểm tra / Ghi chú</th>
        </tr>
      </thead>
      <tbody>${rowsHtml.join('\n')}</tbody>
    </table>
  `;

  return {
    html: `<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8" /></head><body><!--StartFragment-->${tableHtml}<!--EndFragment--></body></html>`,
    plainText: plainLines.join('\n'),
  };
}

async function buildDt2CardsOutlookHtml(draft: InspectionReportDraft): Promise<{
  html: string;
  plainText: string;
}> {
  const formattedDate = formatIsoToDdMmYyyy(draft.inspectionDateIso);
  const flattened = flattenDraftFindingsForDt2(draft);
  const cellFont = `font-family:'Times New Roman', Times, serif; font-size:10.5pt; color:#000000;`;
  const borderCss = 'border:1px solid #000000; mso-border-alt:solid windowtext .5pt;';

  const plainLines: string[] = [];
  const cardsHtml: string[] = [];

  for (const item of flattened) {
    plainLines.push(
      `${item.code} | ${item.row.area} | ${item.row.category} | ${item.row.details.replace(/\r?\n/g, ' ')}`,
    );
    let imagesHtml = '<div style="padding:40px; color:#64748b; font-style:italic;">(Chưa có ảnh hiện trường)</div>';
    const imgs = item.row.images.slice(0, 3);
    if (imgs.length > 0) {
      const slotMaxW = Math.floor((880 - 8 * (imgs.length - 1)) / imgs.length);
      const prepared = (
        await Promise.all(imgs.map((im) => prepareEmailImage(im, slotMaxW, 380).catch(() => null)))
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

    cardsHtml.push(`
      <table border="1" cellspacing="0" cellpadding="6" width="920" style="border-collapse:collapse; mso-table-lspace:0pt; mso-table-rspace:0pt; ${borderCss} ${cellFont} width:920px; margin-bottom:18px;">
        <tr>
          <td width="100" align="center" valign="middle" bgcolor="#E5E7EB" style="${borderCss} ${cellFont} background-color:#E5E7EB; font-weight:bold; font-size:12pt;">${escapeHtml(item.code)} / ${String(flattened.length).padStart(2, '0')}</td>
          <td width="240" align="left" valign="middle" bgcolor="#F3F4F6" style="${borderCss} ${cellFont} background-color:#F3F4F6; font-weight:bold;">KHU VỰC: ${escapeHtml(item.row.area || '—')}</td>
          <td width="160" align="center" valign="middle" bgcolor="#F3F4F6" style="${borderCss} ${cellFont} background-color:#F3F4F6; font-weight:bold;">${escapeHtml(item.row.category || '—')}</td>
          <td width="220" align="left" valign="middle" bgcolor="#F3F4F6" style="${borderCss} ${cellFont} background-color:#F3F4F6;">Phụ trách: ${escapeHtml(item.row.owner || '..........')}</td>
          <td width="200" align="center" valign="middle" bgcolor="#F3F4F6" style="${borderCss} ${cellFont} background-color:#F3F4F6;">${escapeHtml(formattedDate)}</td>
        </tr>
        <tr>
          <td colspan="5" align="left" valign="middle" style="${borderCss} ${cellFont} font-size:11.5pt; padding:8px;"><strong>VẤN ĐỀ:</strong> ${escapeHtml(item.row.details || '(Chưa nhập chi tiết)')}</td>
        </tr>
        <tr>
          <td colspan="5" align="center" valign="middle" style="${borderCss} ${cellFont} padding:12px;">${imagesHtml}</td>
        </tr>
        <tr>
          <td colspan="3" align="left" valign="middle" style="${borderCss} ${cellFont} padding:8px;"><strong>Ghi chú hiện trường:</strong> ${escapeHtml(item.row.notes || '')}</td>
          <td colspan="2" align="left" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:8px;">[  ] Đạt &nbsp;&nbsp; [  ] Chưa đạt &nbsp;&nbsp; Ký: ............</td>
        </tr>
      </table>
    `);
  }

  return {
    html: `<!DOCTYPE html><html xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8" /></head><body><!--StartFragment-->${cardsHtml.join('\n')}<!--EndFragment--></body></html>`,
    plainText: plainLines.join('\n'),
  };
}

export async function copyReportHtmlToClipboard(
  draft: InspectionReportDraft,
  sheet: 'sheet1' | 'sheet2' | 'sheet3' = 'sheet1',
): Promise<void> {
  const effectiveMode = getEffectiveReportLayoutMode(draft);
  let payload: { html: string; plainText: string };

  if (effectiveMode === 'dt2_field') {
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
    throw new Error('Trình duyệt chặn quyền ghi Clipboard. Hãy thử lại trên Chrome/Edge.');
  }
}
