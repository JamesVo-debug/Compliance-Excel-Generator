import ExcelJS from 'exceljs';
import { createId, FACTORY_OPTIONS } from '../data/presets';
import { ALL_SEMANTIC_ZONE_GROUPS } from '../data/factoryZones';
import { CroppedImage, FindingRow } from '../types/report';
import { encodeCanvasOptimized, loadImageElement } from './imageHelpers';

export interface ParsedExcelFinding {
  id: string;
  sectionTitle: string;
  excelRowNumber: number;
  row: FindingRow;
}

export interface ParsedExcelWorkbookResult {
  sheetName: string;
  factoryId?: string;
  factoryLabel?: string;
  inspectionDateText?: string;
  inspectionDateIso?: string;
  findings: ParsedExcelFinding[];
  totalImagesImported: number;
}

function colLettersToNumber(letters: string): number {
  let num = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    num = num * 26 + (upper.charCodeAt(i) - 64);
  }
  return num;
}

/** "▸ LỖI MỚI (2)" and "LỖI MỚI (2 lỗi)" both came from a section called "LỖI MỚI". */
export function cleanSectionBanner(text: string): string {
  return text
    .replace(/^▸\s*/, '')
    .replace(/\s*\(\d+(\s*lỗi)?\)\s*$/i, '')
    .trim();
}

/** Drops the zone label the "modern" layout prints under each area name. */
export function cleanAreaLabel(text: string): string {
  const lines = text.split('\n');
  const last = lines[lines.length - 1].trim();
  const isZoneLabel = ALL_SEMANTIC_ZONE_GROUPS.some((group) => group.shortLabel === last);
  return (lines.length > 1 && isZoneLabel ? lines.slice(0, -1).join('\n') : text).trim();
}

interface MergeRange {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

function parseMergeRef(ref: string): MergeRange | null {
  const m = ref.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i);
  if (!m) return null;
  return {
    left: colLettersToNumber(m[1]),
    top: Number(m[2]),
    right: colLettersToNumber(m[3]),
    bottom: Number(m[4]),
  };
}

function extractCellString(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (val instanceof Date) {
    const d = String(val.getDate()).padStart(2, '0');
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const y = val.getFullYear();
    return `${d}.${m}.${y}`;
  }
  if (typeof val === 'object') {
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((rt) => rt.text).join('').trim();
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text.trim();
    }
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return extractCellString(val.result as ExcelJS.CellValue);
    }
  }
  return '';
}

async function excelImageBufferToCroppedWebp(
  buffer: ArrayBuffer | Uint8Array,
  extension?: string,
): Promise<CroppedImage | null> {
  const ext = (extension || 'jpeg').toLowerCase();
  const mime =
    ext === 'png'
      ? 'image/png'
      : ext === 'gif'
        ? 'image/gif'
        : ext === 'webp'
          ? 'image/webp'
          : 'image/jpeg';

  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const blobCopy = new Uint8Array(bytes.byteLength);
  blobCopy.set(bytes);
  const blob = new Blob([blobCopy.buffer], { type: mime });
  const objectUrl = URL.createObjectURL(blob);

  try {
    const img = await loadImageElement(objectUrl);
    const maxDim = 1000;
    let w = Math.max(1, img.naturalWidth || 800);
    let h = Math.max(1, img.naturalHeight || 600);
    if (w > maxDim || h > maxDim) {
      const ratio = Math.min(maxDim / w, maxDim / h);
      w = Math.round(w * ratio);
      h = Math.round(h * ratio);
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    return {
      id: createId('img'),
      dataUrl: encodeCanvasOptimized(canvas, 0.78),
      width: w,
      height: h,
    };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function parseDdMmYyyyToIso(text: string): string | undefined {
  const m = text.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (!m) return undefined;
  const dd = m[1].padStart(2, '0');
  const mm = m[2].padStart(2, '0');
  const yyyy = m[3];
  return `${yyyy}-${mm}-${dd}`;
}

export async function parseFindingsFromExcelBuffer(
  arrayBuffer: ArrayBuffer,
): Promise<ParsedExcelWorkbookResult> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(arrayBuffer);

  // Pick first worksheet that is NOT the checklist sheet (or fallback to first sheet)
  const ws =
    wb.worksheets.find(
      (sheet) => !sheet.name.toLowerCase().includes('lỗi khắc phục'),
    ) ?? wb.worksheets[0];

  if (!ws) {
    throw new Error('Không tìm thấy trang tính nào trong file Excel.');
  }

  let inspectionDateText: string | undefined;
  let inspectionDateIso: string | undefined;
  let factoryLabel: string | undefined;
  let factoryId: string | undefined;

  // Inspect top 4 rows for Ngày / Nhà máy metadata
  for (let r = 1; r <= Math.min(4, ws.rowCount); r += 1) {
    const metaRow = ws.getRow(r);
    metaRow.eachCell({ includeEmpty: false }, (cell) => {
      const txt = extractCellString(cell.value);
      if (!txt) return;
      if (!inspectionDateIso) {
        const parsedIso = parseDdMmYyyyToIso(txt);
        if (parsedIso) {
          inspectionDateText = txt;
          inspectionDateIso = parsedIso;
        }
      }
      if (!factoryLabel && txt.toLowerCase().includes('nhà máy')) {
        const cleaned = txt.replace(/^nhà máy\s*:\s*/i, '').trim();
        if (cleaned) {
          factoryLabel = cleaned;
          const matched = FACTORY_OPTIONS.find(
            (f) =>
              f.label.toLowerCase() === cleaned.toLowerCase() ||
              cleaned.toLowerCase().includes(f.filePrefix.toLowerCase()),
          );
          if (matched) factoryId = matched.id;
        }
      }
    });
  }

  // Locate header row (Phân loại / Chi tiết)
  let headerRowNum = 3;
  let colMap = {
    category: 1,
    area: 2,
    details: 3,
    owner: 4,
    dueDate: 5,
    notes: 7,
  };

  for (let r = 1; r <= Math.min(15, ws.rowCount); r += 1) {
    const row = ws.getRow(r);
    let foundCatCol = 0;
    let foundDetailsCol = 0;
    let foundAreaCol = 0;
    let foundOwnerCol = 0;
    let foundDueCol = 0;
    let foundNotesCol = 0;

    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const text = extractCellString(cell.value).toLowerCase();
      if (text.includes('phân loại')) foundCatCol = colNumber;
      else if (text.includes('khu vực')) foundAreaCol = colNumber;
      else if (text.includes('chi tiết') || text.includes('miêu tả')) foundDetailsCol = colNumber;
      else if (text.includes('người thực hiện') || text.includes('phụ trách')) foundOwnerCol = colNumber;
      else if (text.includes('ngày hoàn thành') || text.includes('hạn ht')) foundDueCol = colNumber;
      else if (
        text.includes('ghi chú') ||
        text.includes('xác nhận') ||
        text.includes('kiểm tra tại chỗ') ||
        text.includes('trạng thái')
      ) {
        foundNotesCol = colNumber;
      }
    });

    if (foundCatCol && foundDetailsCol) {
      headerRowNum = r;
      colMap = {
        category: foundCatCol,
        area: foundAreaCol || 2,
        details: foundDetailsCol,
        owner: foundOwnerCol,
        dueDate: foundDueCol,
        notes: foundNotesCol,
      };
      break;
    }
  }

  // Parse merge ranges so vertical merges fill down and full-row merges mark section banners
  const rawMerges = Array.isArray(ws.model?.merges) ? ws.model.merges : [];
  const merges: MergeRange[] = rawMerges
    .map(parseMergeRef)
    .filter((m): m is MergeRange => Boolean(m));

  const bannerMergeByRow = new Map<number, MergeRange>();
  for (const m of merges) {
    if (m.top === m.bottom && m.left === 1 && m.right >= 5) {
      bannerMergeByRow.set(m.top, m);
    }
  }

  // Index embedded worksheet images by 1-based Excel row number
  const imagesByRow = new Map<number, { sortX: number; buffer: ArrayBuffer | Uint8Array; ext?: string }[]>();
  const wsImages = ws.getImages();
  for (const imgRef of wsImages) {
    const tl = imgRef.range?.tl as
      | { nativeRow?: number; row?: number; nativeCol?: number; col?: number; nativeColOff?: number }
      | undefined;
    if (!tl) continue;

    const zeroRow = typeof tl.nativeRow === 'number' ? tl.nativeRow : Math.floor(tl.row ?? -1);
    if (zeroRow < 0) continue;
    const excelRow = zeroRow + 1;

    const media = wb.getImage(Number(imgRef.imageId)) as
      | { buffer?: ArrayBuffer | Uint8Array; extension?: string }
      | undefined;
    if (!media?.buffer) continue;

    const col = typeof tl.nativeCol === 'number' ? tl.nativeCol : (tl.col ?? 0);
    const colOff = typeof tl.nativeColOff === 'number' ? tl.nativeColOff : 0;
    const sortX = col * 10000000 + colOff;

    const list = imagesByRow.get(excelRow) ?? [];
    list.push({ sortX, buffer: media.buffer, ext: media.extension });
    imagesByRow.set(excelRow, list);
  }

  // Fallback for DT2 Visual Field Print / Modern workbooks where images live on Sheet "Ảnh hiện trường"
  const dt2PhotoSheet = wb.worksheets.find((sheet) =>
    sheet.name.toLowerCase().includes('ảnh hiện trường'),
  );
  const dt2ImagesByCardIdx = new Map<
    number,
    { sortY: number; sortX: number; buffer: ArrayBuffer | Uint8Array; ext?: string }[]
  >();
  if (dt2PhotoSheet && imagesByRow.size === 0) {
    // Detect whether cards are 6 rows (dt2_field) or 7 rows (dt2_modern) by checking row 7 merge/footer
    const firstRow7Val = extractCellString(dt2PhotoSheet.getRow(7).getCell(1).value).toLowerCase();
    const rowsPerCard =
      firstRow7Val.includes('đã hoàn thành') ||
      firstRow7Val.includes('ghi chú') ||
      firstRow7Val.includes('biện pháp xử lý') ||
      firstRow7Val.includes('ghi chú hiện trường')
        ? 7
        : 6;
    for (const imgRef of dt2PhotoSheet.getImages()) {
      const tl = imgRef.range?.tl as
        | { nativeRow?: number; row?: number; nativeCol?: number; col?: number; nativeColOff?: number }
        | undefined;
      if (!tl) continue;
      const zeroRow = typeof tl.nativeRow === 'number' ? tl.nativeRow : Math.floor(tl.row ?? -1);
      if (zeroRow < 0) continue;
      const cardIndex = Math.floor(zeroRow / rowsPerCard) + 1;
      const media = wb.getImage(Number(imgRef.imageId)) as
        | { buffer?: ArrayBuffer | Uint8Array; extension?: string }
        | undefined;
      if (!media?.buffer) continue;
      const col = typeof tl.nativeCol === 'number' ? tl.nativeCol : (tl.col ?? 0);
      const colOff = typeof tl.nativeColOff === 'number' ? tl.nativeColOff : 0;
      const list = dt2ImagesByCardIdx.get(cardIndex) ?? [];
      list.push({ sortY: zeroRow, sortX: col * 10000000 + colOff, buffer: media.buffer, ext: media.extension });
      dt2ImagesByCardIdx.set(cardIndex, list);
    }
  }

  const findings: ParsedExcelFinding[] = [];
  let currentSectionTitle = 'LỖI TỒN ĐỌNG';
  let lastCategory = '';
  let lastArea = '';
  let totalImagesImported = 0;
  let dt2CardCounter = 0;

  const startRow = headerRowNum + 1;
  for (let r = startRow; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);

    // Check if row is a section banner (e.g., LỖI MỚI, LỖI TỒN ĐỌNG)
    const bannerMerge = bannerMergeByRow.get(r);
    if (bannerMerge) {
      const bannerText = extractCellString(row.getCell(1).value);
      if (bannerText) {
        currentSectionTitle = cleanSectionBanner(bannerText) || bannerText;
        lastCategory = '';
        lastArea = '';
      }
      continue;
    }

    const catCell = row.getCell(colMap.category);
    const areaCell = row.getCell(colMap.area);
    const detailsText = extractCellString(row.getCell(colMap.details).value);
    const ownerText = colMap.owner > 0 ? extractCellString(row.getCell(colMap.owner).value) : '';
    const dueDateText =
      colMap.dueDate > 0 ? extractCellString(row.getCell(colMap.dueDate).value) : '';
    let notesText = colMap.notes > 0 ? extractCellString(row.getCell(colMap.notes).value) : '';
    const strippedNotes = notesText
      .replace(
        /^(\[\s*\]|☐|□)\s*(Đạt|Đã hoàn thành)\s*(\|\s*)?(\[\s*\]|☐|□)\s*(Chưa|Chưa hoàn thành)\s*\|?\s*/i,
        '',
      )
      .replace(/^Ghi chú:\s*/i, '')
      .replace(/^(\[\s*\]|☐|□)\s*(Đạt|Đã hoàn thành)\s*·\s*/i, '')
      .trim();
    notesText = strippedNotes;

    // Handle merged Category/Area cells in ExcelJS (master cell holds value)
    let categoryText = extractCellString(
      catCell.isMerged && catCell.master ? catCell.master.value : catCell.value,
    );
    let areaText = extractCellString(
      areaCell.isMerged && areaCell.master ? areaCell.master.value : areaCell.value,
    );
    areaText = cleanAreaLabel(areaText);

    // Skip empty section placeholder rows
    if (
      detailsText.includes('Chưa có dòng lỗi nào') ||
      categoryText.includes('Chưa có dòng lỗi nào') ||
      detailsText.includes('Chưa có hạng mục nào') ||
      categoryText.includes('Chưa có hạng mục nào')
    ) {
      continue;
    }

    let rowImgSpecs = (imagesByRow.get(r) ?? []).sort((a, b) => a.sortX - b.sortX).slice(0, 3);
    if (rowImgSpecs.length === 0 && dt2ImagesByCardIdx.size > 0 && (detailsText || categoryText || areaText)) {
      dt2CardCounter += 1;
      // Photo pages can be in a different order from this list, so follow the "Trang N" reference
      let photoPage = dt2CardCounter;
      row.eachCell({ includeEmpty: false }, (cell) => {
        const ref = extractCellString(cell.value).match(/^Trang (\d+)$/i);
        if (ref) photoPage = Number(ref[1]);
      });
      rowImgSpecs = (dt2ImagesByCardIdx.get(photoPage) ?? [])
        .sort((a, b) => a.sortY - b.sortY || a.sortX - b.sortX)
        .slice(0, 3);
    }

    // Heuristic section header if unmerged single bold Col A text without details/images
    if (categoryText && !areaText && !detailsText && rowImgSpecs.length === 0 && !ownerText) {
      currentSectionTitle = categoryText;
      lastCategory = '';
      lastArea = '';
      continue;
    }

    if (!categoryText && (detailsText || rowImgSpecs.length > 0)) {
      categoryText = lastCategory;
    }
    if (!areaText && (detailsText || rowImgSpecs.length > 0)) {
      areaText = lastArea;
    }

    if (categoryText) lastCategory = categoryText;
    if (areaText) lastArea = areaText;

    // Skip completely empty rows
    if (!detailsText && rowImgSpecs.length === 0 && !ownerText && !notesText) {
      continue;
    }

    const croppedImages: CroppedImage[] = [];
    for (const spec of rowImgSpecs) {
      const converted = await excelImageBufferToCroppedWebp(spec.buffer, spec.ext);
      if (converted) {
        croppedImages.push(converted);
        totalImagesImported += 1;
      }
    }

    findings.push({
      id: createId('xls'),
      sectionTitle: currentSectionTitle,
      excelRowNumber: r,
      row: {
        id: createId('row'),
        category: categoryText === 'Hành chính' ? 'Hành Chánh' : categoryText,
        area: areaText,
        details: detailsText,
        owner: ownerText,
        dueDate: dueDateText,
        images: croppedImages,
        notes: notesText,
      },
    });
  }

  return {
    sheetName: ws.name,
    factoryId,
    factoryLabel,
    inspectionDateText,
    inspectionDateIso,
    findings,
    totalImagesImported,
  };
}

export async function parseFindingsFromExcelFile(
  file: File,
): Promise<ParsedExcelWorkbookResult> {
  const arrayBuffer = await file.arrayBuffer();
  return parseFindingsFromExcelBuffer(arrayBuffer);
}
