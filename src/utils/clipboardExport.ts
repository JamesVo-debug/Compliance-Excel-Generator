import { CHECKLIST_HEADER_NOTE, CHECKLIST_HEADER_TITLE } from '../data/checklistDefaults';
import { getFactoryOption } from '../data/presets';
import { CroppedImage, InspectionReportDraft } from '../types/report';
import { formatIsoToDdMmYyyy } from './dateHelpers';
import { loadImageElement } from './imageHelpers';
import { computeSectionMergeSpans } from './mergeHelpers';
import { computeSmartRowMetrics } from './rowSizing';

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
): { width: number; height: number } {
  const natW = img.width > 0 ? img.width : 800;
  const natH = img.height > 0 ? img.height : 600;
  const scale = Math.min(slotMaxW / natW, maxH / natH, 1);
  return {
    width: Math.max(24, Math.round(natW * scale)),
    height: Math.max(24, Math.round(natH * scale)),
  };
}

async function buildSheet1OutlookHtml(draft: InspectionReportDraft): Promise<{
  html: string;
  plainText: string;
}> {
  const formattedDate = formatIsoToDdMmYyyy(draft.inspectionDateIso);
  const factoryLabel = getFactoryOption(draft.factoryId).label;
  const cellFont = "font-family:'Times New Roman', Times, serif; font-size:11pt; color:#000000;";
  const borderCss = 'border:1px solid #000000; mso-border-alt:solid windowtext .5pt;';
  const colFInnerWidth = 500;
  const maxImgHeight = 175;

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
        <td colspan="7" align="left" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:3px 6px;">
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

    const mergeSpans = computeSectionMergeSpans(section.rows);
    const useSmartSizing = Boolean(draft.smartRowSizing);

    for (let idx = 0; idx < section.rows.length; idx += 1) {
      const finding = section.rows[idx];
      const meta = mergeSpans[idx];
      const metrics = computeSmartRowMetrics(finding, meta, useSmartSizing);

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
              <td valign="middle" align="left" style="border:none; padding:0 ${i < prepared.length - 1 ? gap : 0}px 0 0;">
                <img src="${im.dataUrl}" width="${im.width}" height="${im.height}" alt="Ảnh lỗi ${i + 1}" style="display:block; width:${im.width}px; height:${im.height}px; border:0;" />
              </td>
            `,
          )
          .join('');
        imagesHtml = `
          <table border="0" cellspacing="0" cellpadding="0" style="border-collapse:collapse; border:none;">
            <tr>${imgCells}</tr>
          </table>
        `;
      }

      const categoryTd =
        meta.categorySpan > 0
          ? `<td rowspan="${meta.categorySpan}" align="center" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:6px;">${
              finding.category.trim() ? escapeHtml(finding.category) : '&nbsp;'
            }</td>`
          : '';

      const areaTd =
        meta.areaSpan > 0
          ? `<td rowspan="${meta.areaSpan}" align="center" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:6px;">${
              finding.area.trim() ? escapeHtml(finding.area) : '&nbsp;'
            }</td>`
          : '';

      rowsHtml.push(`
        <tr style="height:${metrics.emailHeightPx}px;">
          ${categoryTd}
          ${areaTd}
          <td align="left" valign="top" style="${borderCss} ${cellFont} padding:6px;">${
            finding.details.trim() ? escapeHtml(finding.details) : '&nbsp;'
          }</td>
          <td align="left" valign="top" style="${borderCss} ${cellFont} padding:6px;">${
            finding.owner.trim() ? escapeHtml(finding.owner) : '&nbsp;'
          }</td>
          <td align="left" valign="top" style="${borderCss} ${cellFont} padding:6px;">${
            finding.dueDate.trim() ? escapeHtml(finding.dueDate) : '&nbsp;'
          }</td>
          <td align="left" valign="middle" style="${borderCss} ${cellFont} padding:6px;">${imagesHtml}</td>
          <td align="left" valign="top" style="${borderCss} ${cellFont} padding:6px;">${
            finding.notes.trim() ? escapeHtml(finding.notes) : '&nbsp;'
          }</td>
        </tr>
      `);
    }
  }

  const tableHtml = `
    <table border="1" cellspacing="0" cellpadding="4" width="1140" style="border-collapse:collapse; mso-table-lspace:0pt; mso-table-rspace:0pt; ${borderCss} ${cellFont} width:1140px;">
      <colgroup>
        <col width="105" />
        <col width="135" />
        <col width="220" />
        <col width="100" />
        <col width="105" />
        <col width="520" />
        <col width="135" />
      </colgroup>
      <thead>
        <tr>
          <th colspan="7" align="center" valign="middle" style="${borderCss} ${cellFont} font-size:13pt; font-weight:bold; padding:6px;">
            BÁO CÁO KIỂM TRA NHÀ XƯỞNG
          </th>
        </tr>
        <tr>
          <td align="center" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:4px 6px;">Ngày :</td>
          <td align="left" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:4px 6px;">${escapeHtml(formattedDate)}</td>
          <td align="left" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:4px 6px;">Nhà máy: ${escapeHtml(factoryLabel)}</td>
          <td style="${borderCss} ${cellFont} padding:4px 6px;">&nbsp;</td>
          <td style="${borderCss} ${cellFont} padding:4px 6px;">&nbsp;</td>
          <td style="${borderCss} ${cellFont} padding:4px 6px;">&nbsp;</td>
          <th rowspan="2" align="center" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:4px 6px;">Ghi chú</th>
        </tr>
        <tr>
          <th width="105" align="center" valign="middle" style="${borderCss} ${cellFont} width:105px; font-weight:bold; padding:4px 6px;">Phân loại</th>
          <th width="135" align="center" valign="middle" style="${borderCss} ${cellFont} width:135px; font-weight:bold; padding:4px 6px;">Khu vực</th>
          <th width="220" align="center" valign="middle" style="${borderCss} ${cellFont} width:220px; font-weight:bold; padding:4px 6px;">Chi tiết</th>
          <th width="100" align="center" valign="middle" style="${borderCss} ${cellFont} width:100px; font-weight:bold; padding:4px 6px;">Người thực hiện</th>
          <th width="105" align="center" valign="middle" style="${borderCss} ${cellFont} width:105px; font-weight:bold; padding:4px 6px;">Ngày hoàn thành</th>
          <th width="520" align="center" valign="middle" style="${borderCss} ${cellFont} width:520px; font-weight:bold; padding:4px 6px;">Hình ảnh</th>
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
  const cellFont = "font-family:'Times New Roman', Times, serif; font-size:11pt; color:#000000;";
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
      return `
        <tr>
          <td align="left" valign="top" style="${borderCss} ${cellFont} font-weight:bold; padding:5px 6px;">${
            item.category.trim() ? escapeHtml(item.category) : '&nbsp;'
          }</td>
          <td align="left" valign="top" style="${borderCss} ${cellFont} padding:5px 6px;">${
            item.area.trim() ? escapeHtml(item.area) : '&nbsp;'
          }</td>
          <td align="left" valign="top" style="${borderCss} ${cellFont} padding:5px 6px;">${
            item.details.trim() ? escapeHtml(item.details) : '&nbsp;'
          }</td>
          <td align="left" valign="top" style="${borderCss} ${cellFont} padding:5px 6px;">${
            item.owner.trim() ? escapeHtml(item.owner) : '&nbsp;'
          }</td>
          <td align="left" valign="top" style="${borderCss} ${cellFont} padding:5px 6px;">${
            item.dueDate.trim() ? escapeHtml(item.dueDate) : '&nbsp;'
          }</td>
          <td align="left" valign="top" style="${borderCss} ${cellFont} padding:5px 6px;">${
            item.imageNote.trim() ? escapeHtml(item.imageNote) : '&nbsp;'
          }</td>
          <td align="left" valign="top" style="${borderCss} ${cellFont} padding:5px 6px;">${
            item.notes.trim() ? escapeHtml(item.notes) : '&nbsp;'
          }</td>
        </tr>
      `;
    })
    .join('\n');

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
          <th align="center" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:5px 6px;">Phân loại</th>
          <th align="center" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:5px 6px;">Khu vực</th>
          <th align="center" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:5px 6px;">Chi tiết</th>
          <th align="center" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:5px 6px;">Người thực hiện</th>
          <th align="center" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:5px 6px;">Ngày hoàn thành</th>
          <th align="center" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:5px 6px;">Hình ảnh</th>
          <th align="center" valign="middle" style="${borderCss} ${cellFont} font-weight:bold; padding:5px 6px;">Ghi chú</th>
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

export async function copyReportHtmlToClipboard(
  draft: InspectionReportDraft,
  sheet: 'sheet1' | 'sheet2' = 'sheet1',
): Promise<void> {
  const { html, plainText } =
    sheet === 'sheet1'
      ? await buildSheet1OutlookHtml(draft)
      : buildSheet2OutlookHtml(draft);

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

