import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { parseSheetGridMetrics, SheetGridMetrics } from './excelExport';

const EMU_PER_PX = 9525;

type DiagnosticImageFormat = 'jpg' | 'jpeg' | 'png_opaque' | 'png_alpha' | 'gif';

interface QuickLookCase {
  code: string;
  title: string;
  xmlMechanism: string;
  notes: string;
  accentHex: string;
}

const QUICKLOOK_CASES: QuickLookCase[] = [
  {
    code: 'Q01',
    title: 'twoCellAnchor + Global <a:off x,y> (Chuẩn MS Excel)',
    xmlMechanism: '<a:off x="globalX" y="globalY"/><a:ext cx cy/>',
    notes: 'Sửa lỗi iOS QuickLook xếp chồng ở (0,0) — đang áp dụng vào Xuất Excel chính thức',
    accentHex: '#2563EB',
  },
  {
    code: 'Q02',
    title: 'oneCellAnchor + Global <a:off x,y>',
    xmlMechanism: 'oneCellAnchor + <a:off x="globalX" y="globalY"/>',
    notes: 'Kiểm tra chế độ neo ảnh của Sheet 2 ĐT2 sau khi tính tọa độ toàn trang',
    accentHex: '#0284C7',
  },
  {
    code: 'Q03',
    title: 'twoCellAnchor (Chỉ giữ <a:ext>, bỏ <a:off>)',
    xmlMechanism: '<a:xfrm><a:ext cx cy/></a:xfrm> (không có a:off)',
    notes: 'Đối chiếu nếu iOS QuickLook chỉ cần bỏ a:off x=0 y=0',
    accentHex: '#059669',
  },
  {
    code: 'Q04',
    title: 'twoCellAnchor (Bỏ hẳn <a:xfrm>)',
    xmlMechanism: 'Không có <a:xfrm> trong <xdr:spPr>',
    notes: 'Kiểm tra trình xem iPhone có tự đọc <xdr:from>/<xdr:to> khi thiếu xfrm không',
    accentHex: '#0D9488',
  },
  {
    code: 'Q05',
    title: '<xdr:absoluteAnchor> (Tọa độ tuyệt đối trang)',
    xmlMechanism: '<xdr:absoluteAnchor><xdr:pos x="globalX" y="globalY"/>',
    notes: 'Không neo theo ô — đặt thẳng tọa độ EMU từ góc A1',
    accentHex: '#7C3AED',
  },
  {
    code: 'Q06',
    title: 'twoCellAnchor + Local <a:off colOff, rowOff>',
    xmlMechanism: '<a:off x="colOff" y="rowOff"/> (theo ô)',
    notes: 'Kiểm tra xem iOS có hiểu nhầm tọa độ cục bộ của ô không',
    accentHex: '#D97706',
  },
  {
    code: 'Q07',
    title: 'twoCellAnchor (Bỏ editAs) + Global <a:off>',
    xmlMechanism: '<xdr:twoCellAnchor> (không editAs) + Global a:off',
    notes: 'Kiểm tra xem thuộc tính editAs="oneCell" có gây nhiễu không',
    accentHex: '#4F46E5',
  },
  {
    code: 'Q08',
    title: '3 ảnh xếp ngang trong ô GỘP E:G + Global <a:off>',
    xmlMechanism: '3x twoCellAnchor cạnh nhau + Global <a:off>',
    notes: 'Mô phỏng Cột Hình ảnh 3 ảnh của Mẫu Chuẩn / Ops',
    accentHex: '#0EA5E9',
  },
  {
    code: 'Q09',
    title: 'Khối ĐT2 (gộp 3 dòng × 3 cột) + oneCell + Global <a:off>',
    xmlMechanism: 'Merged 3x3 + oneCellAnchor ở giữa + Global <a:off>',
    notes: 'Mô phỏng chính xác trang A4 Sheet 2 ĐT2',
    accentHex: '#2563EB',
  },
  {
    code: 'Q10',
    title: 'MẪU ĐỐI CHỨNG CŨ (<a:off x="0" y="0"/>)',
    xmlMechanism: '<a:off x="0" y="0"/><a:ext cx cy/>',
    notes: 'Mẫu gây lỗi cũ — trên iPhone ô này sẽ nhảy lên góc trên-trái (0,0)',
    accentHex: '#DC2626',
  },
];

function createCanvasImageDataUrl(
  code: string,
  subtitle: string,
  accentHex: string,
  options: {
    mime: 'image/jpeg' | 'image/png';
    transparentBg?: boolean;
    width?: number;
    height?: number;
    quality?: number;
  },
): string {
  const w = options.width ?? 360;
  const h = options.height ?? 240;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const scale = w / 360;
  ctx.save();
  ctx.scale(scale, scale);

  if (!options.transparentBg) {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, 360, 240);
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(12, 12, 336, 216, 18);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = accentHex;
  ctx.fillRect(24, 24, 312, 54);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(code, 180, 52);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText(subtitle, 180, 122);

  ctx.fillStyle = '#475569';
  ctx.font = '14px sans-serif';
  ctx.fillText(
    `${w}×${h}px · ${options.transparentBg ? 'RGBA Alpha' : options.mime.replace('image/', '').toUpperCase()}`,
    180,
    158,
  );

  ctx.fillStyle = accentHex;
  ctx.fillRect(24, 192, 92, 14);
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(134, 192, 92, 14);
  ctx.fillStyle = '#94A3B8';
  ctx.fillRect(244, 192, 92, 14);

  ctx.restore();
  const dataUrl = canvas.toDataURL(options.mime, options.quality ?? 0.88);
  canvas.width = 0;
  canvas.height = 0;
  return dataUrl;
}

function createRealGif89aDataUrl(stripeColorRgb: [number, number, number]): string {
  const w = 180;
  const h = 120;
  const bytes: number[] = [];

  bytes.push(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);
  bytes.push(w & 0xff, (w >> 8) & 0xff, h & 0xff, (h >> 8) & 0xff, 0xf3, 0x00, 0x00);

  const palette: Array<[number, number, number]> = [
    [248, 250, 252],
    stripeColorRgb,
    [15, 23, 42],
    [255, 255, 255],
    [239, 68, 68],
    [16, 185, 129],
    [59, 130, 246],
    [245, 158, 11],
  ];
  while (palette.length < 16) {
    palette.push([203, 213, 225]);
  }
  for (const [r, g, b] of palette) {
    bytes.push(r, g, b);
  }

  bytes.push(0x2c, 0, 0, 0, 0, w & 0xff, (w >> 8) & 0xff, h & 0xff, (h >> 8) & 0xff, 0x00);
  bytes.push(0x04);

  const codes: number[] = [16];
  let sinceClear = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let colorIdx = 0;
      if (x < 6 || x >= w - 6 || y < 6 || y >= h - 6) {
        colorIdx = 2;
      } else if (y < 36) {
        colorIdx = 1;
      } else if (y >= 54 && y <= 84 && x >= 30 && x < w - 30) {
        colorIdx = Math.floor((x - 30) / 20) % 2 === 0 ? 1 : 2;
      } else if (y >= 94 && y <= 104) {
        colorIdx = (Math.floor(x / 36) % 4) + 4;
      }
      codes.push(colorIdx);
      sinceClear += 1;
      if (sinceClear >= 12) {
        codes.push(16);
        sinceClear = 0;
      }
    }
  }
  codes.push(17);

  const lzwData: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;
  for (const code of codes) {
    bitBuf |= (code & 0x1f) << bitCount;
    bitCount += 5;
    while (bitCount >= 8) {
      lzwData.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  }
  if (bitCount > 0) {
    lzwData.push(bitBuf & 0xff);
  }

  for (let i = 0; i < lzwData.length; i += 255) {
    const chunk = lzwData.slice(i, i + 255);
    bytes.push(chunk.length, ...chunk);
  }
  bytes.push(0x00);
  bytes.push(0x3b);

  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `data:image/gif;base64,${btoa(binary)}`;
}

function buildDiagnosticImageDataUrl(
  code: string,
  subtitle: string,
  format: DiagnosticImageFormat,
  accentHex: string,
): { dataUrl: string; extension: 'jpeg' | 'png' | 'gif' } {
  if (format === 'gif') {
    return {
      dataUrl: createRealGif89aDataUrl([147, 51, 234]),
      extension: 'gif',
    };
  }
  if (format === 'png_opaque') {
    return {
      dataUrl: createCanvasImageDataUrl(code, subtitle, accentHex, {
        mime: 'image/png',
        transparentBg: false,
      }),
      extension: 'png',
    };
  }
  if (format === 'png_alpha') {
    return {
      dataUrl: createCanvasImageDataUrl(code, subtitle, accentHex, {
        mime: 'image/png',
        transparentBg: true,
      }),
      extension: 'png',
    };
  }
  return {
    dataUrl: createCanvasImageDataUrl(code, subtitle, accentHex, {
      mime: 'image/jpeg',
      width: 450,
      height: 300,
      quality: 0.86,
    }),
    extension: 'jpeg',
  };
}

/**
 * Patches the diagnostic workbook with full sheet-coordinate awareness PLUS per-row surgical
 * overrides on Sheet 1 so iPhone QuickLook behavior can be verified cleanly.
 */
async function patchDiagnosticWorkbookBuffer(
  rawBuffer: ArrayBuffer,
  options: {
    keepJpegImageNumbers: Set<number>;
    rowModeOverrides0: Map<
      number,
      'no_a_off' | 'no_a_xfrm' | 'absolute_anchor' | 'local_a_off' | 'strip_edit_as' | 'zero_a_off'
    >;
  },
): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(rawBuffer);

  // 1. Selectively normalize .jpeg -> .jpg unless explicitly kept as .jpeg for Sheet 2 stress test
  const jpegPaths = Object.keys(zip.files).filter((name) =>
    /^xl\/media\/image(\d+)\.jpeg$/i.test(name),
  );
  let keptAnyJpeg = false;
  let renamedAnyJpeg = false;
  const keptMediaFilenames = new Set<string>();

  for (const oldPath of jpegPaths) {
    const numMatch = oldPath.match(/image(\d+)\.jpeg$/i);
    const imgNum = numMatch ? Number(numMatch[1]) : -1;
    if (options.keepJpegImageNumbers.has(imgNum)) {
      keptAnyJpeg = true;
      keptMediaFilenames.add(`image${imgNum}.jpeg`);
      continue;
    }
    const fileObj = zip.file(oldPath);
    if (!fileObj) continue;
    const bytes = await fileObj.async('uint8array');
    const newPath = oldPath.replace(/\.jpeg$/i, '.jpg');
    zip.file(newPath, bytes);
    zip.remove(oldPath);
    renamedAnyJpeg = true;
  }

  if (renamedAnyJpeg) {
    const relsPaths = Object.keys(zip.files).filter((name) =>
      /^xl\/drawings\/_rels\/.*\.rels$/i.test(name),
    );
    for (const relsPath of relsPaths) {
      const relsFile = zip.file(relsPath);
      if (!relsFile) continue;
      let xml = await relsFile.async('string');
      xml = xml.replace(/\.\.\/media\/(image\d+)\.jpeg"/gi, (_m, imgBase: string) => {
        const fileName = `${imgBase}.jpeg`;
        return keptMediaFilenames.has(fileName)
          ? `../media/${imgBase}.jpeg"`
          : `../media/${imgBase}.jpg"`;
      });
      zip.file(relsPath, xml);
    }

    const ctFile = zip.file('[Content_Types].xml');
    if (ctFile) {
      let ctXml = await ctFile.async('string');
      if (!keptAnyJpeg) {
        ctXml = ctXml.replace(/Extension="jpeg"/gi, 'Extension="jpg"');
      } else if (!/Extension="jpg"/i.test(ctXml)) {
        ctXml = ctXml.replace(
          '</Types>',
          '<Default Extension="jpg" ContentType="image/jpeg"/></Types>',
        );
      }
      zip.file('[Content_Types].xml', ctXml);
    }
  }

  // 2. Map drawing -> worksheet metrics
  const drawingToSheetMetrics = new Map<string, SheetGridMetrics>();
  const sheetRelsPaths = Object.keys(zip.files).filter((name) =>
    /^xl\/worksheets\/_rels\/sheet\d+\.xml\.rels$/i.test(name),
  );
  for (const relsPath of sheetRelsPaths) {
    const relsFile = zip.file(relsPath);
    if (!relsFile) continue;
    const relsXml = await relsFile.async('string');
    const targetMatch = relsXml.match(/Target="\.\.\/drawings\/(drawing\d+\.xml)"/i);
    if (!targetMatch) continue;
    const drawingZipPath = `xl/drawings/${targetMatch[1]}`;
    const sheetZipPath = relsPath
      .replace(/^xl\/worksheets\/_rels\//, 'xl/worksheets/')
      .replace(/\.rels$/, '');
    const sheetFile = zip.file(sheetZipPath);
    if (!sheetFile) continue;
    const sheetXml = await sheetFile.async('string');
    drawingToSheetMetrics.set(drawingZipPath, parseSheetGridMetrics(sheetXml));
  }

  // 3. Patch drawing1.xml & drawing2.xml
  const drawingPaths = Object.keys(zip.files)
    .filter((name) => /^xl\/drawings\/drawing\d+\.xml$/i.test(name))
    .sort();

  for (const drawingPath of drawingPaths) {
    const isSheet1Drawing = drawingPath.endsWith('drawing1.xml');
    const drawingFile = zip.file(drawingPath);
    if (!drawingFile) continue;
    const metrics = drawingToSheetMetrics.get(drawingPath);
    let xml = await drawingFile.async('string');

    xml = xml.replace(
      /<xdr:twoCellAnchor([^>]*)>([\s\S]*?)<\/xdr:twoCellAnchor>/g,
      (_full, attrs: string, inner: string) => {
        const fromMatch = inner.match(
          /<xdr:from>[\s\S]*?<xdr:col>(\d+)<\/xdr:col>[\s\S]*?<xdr:colOff>(\d+)<\/xdr:colOff>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>[\s\S]*?<xdr:rowOff>(\d+)<\/xdr:rowOff>[\s\S]*?<\/xdr:from>/,
        );
        const toMatch = inner.match(
          /<xdr:to>[\s\S]*?<xdr:col>(\d+)<\/xdr:col>[\s\S]*?<xdr:colOff>(\d+)<\/xdr:colOff>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>[\s\S]*?<xdr:rowOff>(\d+)<\/xdr:rowOff>[\s\S]*?<\/xdr:to>/,
        );

        let patchedInner = inner.replace(
          /<a:extLst>\s*<a:ext uri="\{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236\}">[\s\S]*?<\/a:ext>\s*<\/a:extLst>/g,
          '',
        );

        if (!fromMatch || !toMatch) {
          return `<xdr:twoCellAnchor${attrs}>${patchedInner}</xdr:twoCellAnchor>`;
        }

        const fromCol = Number(fromMatch[1]);
        const fromColOff = Number(fromMatch[2]);
        const fromRow = Number(fromMatch[3]);
        const fromRowOff = Number(fromMatch[4]);

        const toCol = Number(toMatch[1]);
        const toColOff = Number(toMatch[2]);
        const toRow = Number(toMatch[3]);
        const toRowOff = Number(toMatch[4]);

        const globalFromX = metrics ? metrics.getColStartEmu(fromCol) + fromColOff : fromColOff;
        const globalFromY = metrics ? metrics.getRowStartEmu(fromRow) + fromRowOff : fromRowOff;
        const globalToX = metrics ? metrics.getColStartEmu(toCol) + toColOff : toColOff;
        const globalToY = metrics ? metrics.getRowStartEmu(toRow) + toRowOff : toRowOff;
        const cx = Math.max(EMU_PER_PX, globalToX - globalFromX);
        const cy = Math.max(EMU_PER_PX, globalToY - globalFromY);

        const mode = isSheet1Drawing ? options.rowModeOverrides0.get(fromRow) : undefined;

        if (mode === 'no_a_off') {
          patchedInner = patchedInner.replace(
            /<a:xfrm>\s*<a:off[^>]*\/>\s*<a:ext[^>]*\/>\s*<\/a:xfrm>/,
            `<a:xfrm><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`,
          );
        } else if (mode === 'no_a_xfrm') {
          patchedInner = patchedInner.replace(
            /<a:xfrm>\s*<a:off[^>]*\/>\s*<a:ext[^>]*\/>\s*<\/a:xfrm>/,
            '',
          );
        } else if (mode === 'local_a_off') {
          patchedInner = patchedInner.replace(
            /<a:xfrm>\s*<a:off[^>]*\/>\s*<a:ext[^>]*\/>\s*<\/a:xfrm>/,
            `<a:xfrm><a:off x="${fromColOff}" y="${fromRowOff}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`,
          );
        } else if (mode === 'zero_a_off') {
          patchedInner = patchedInner.replace(
            /<a:xfrm>\s*<a:off[^>]*\/>\s*<a:ext[^>]*\/>\s*<\/a:xfrm>/,
            `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`,
          );
        } else if (mode === 'absolute_anchor') {
          patchedInner = patchedInner.replace(
            /<xdr:from>[\s\S]*?<\/xdr:from>\s*<xdr:to>[\s\S]*?<\/xdr:to>/,
            `<xdr:pos x="${globalFromX}" y="${globalFromY}"/><xdr:ext cx="${cx}" cy="${cy}"/>`,
          );
          patchedInner = patchedInner.replace(
            /<a:xfrm>\s*<a:off[^>]*\/>\s*<a:ext[^>]*\/>\s*<\/a:xfrm>/,
            `<a:xfrm><a:off x="${globalFromX}" y="${globalFromY}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`,
          );
          return `<xdr:absoluteAnchor>${patchedInner}</xdr:absoluteAnchor>`;
        } else {
          patchedInner = patchedInner.replace(
            /<a:xfrm>\s*<a:off[^>]*\/>\s*<a:ext[^>]*\/>\s*<\/a:xfrm>/,
            `<a:xfrm><a:off x="${globalFromX}" y="${globalFromY}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`,
          );
        }

        const finalAttrs = mode === 'strip_edit_as' ? '' : attrs;
        return `<xdr:twoCellAnchor${finalAttrs}>${patchedInner}</xdr:twoCellAnchor>`;
      },
    );

    xml = xml.replace(
      /<xdr:oneCellAnchor([^>]*)>([\s\S]*?)<\/xdr:oneCellAnchor>/g,
      (_full, attrs: string, inner: string) => {
        const fromMatch = inner.match(
          /<xdr:from>[\s\S]*?<xdr:col>(\d+)<\/xdr:col>[\s\S]*?<xdr:colOff>(\d+)<\/xdr:colOff>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>[\s\S]*?<xdr:rowOff>(\d+)<\/xdr:rowOff>[\s\S]*?<\/xdr:from>/,
        );
        const extMatch = inner.match(/<xdr:ext\s+cx="(\d+)"\s+cy="(\d+)"\s*\/>/);
        let patchedInner = inner.replace(
          /<a:extLst>\s*<a:ext uri="\{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236\}">[\s\S]*?<\/a:ext>\s*<\/a:extLst>/g,
          '',
        );
        if (extMatch) {
          const fromCol = fromMatch ? Number(fromMatch[1]) : 0;
          const fromColOff = fromMatch ? Number(fromMatch[2]) : 0;
          const fromRow = fromMatch ? Number(fromMatch[3]) : 0;
          const fromRowOff = fromMatch ? Number(fromMatch[4]) : 0;
          const globalFromX = metrics ? metrics.getColStartEmu(fromCol) + fromColOff : fromColOff;
          const globalFromY = metrics ? metrics.getRowStartEmu(fromRow) + fromRowOff : fromRowOff;
          const cx = Math.max(EMU_PER_PX, Number(extMatch[1]));
          const cy = Math.max(EMU_PER_PX, Number(extMatch[2]));
          patchedInner = patchedInner.replace(
            /<a:xfrm>\s*<a:off[^>]*\/>\s*<a:ext[^>]*\/>\s*<\/a:xfrm>/,
            `<a:xfrm><a:off x="${globalFromX}" y="${globalFromY}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`,
          );
        }

        return `<xdr:oneCellAnchor${attrs}>${patchedInner}</xdr:oneCellAnchor>`;
      },
    );

    zip.file(drawingPath, xml);
  }

  return (await zip.generateAsync({
    type: 'arraybuffer',
    compression: 'DEFLATE',
  })) as ArrayBuffer;
}

const BORDER_SIDE: Partial<ExcelJS.Border> = {
  style: 'thin',
  color: { argb: 'FF94A3B8' },
};
const CELL_BORDER: Partial<ExcelJS.Borders> = {
  top: BORDER_SIDE,
  left: BORDER_SIDE,
  bottom: BORDER_SIDE,
  right: BORDER_SIDE,
};

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export async function buildZaloDiagnosticWorkbook(): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Compliance Report Diagnostic';
  wb.created = new Date();
  wb.modified = new Date();

  const keepJpegImageNumbers = new Set<number>();
  const rowModeOverrides0 = new Map<
    number,
    'no_a_off' | 'no_a_xfrm' | 'absolute_anchor' | 'local_a_off' | 'strip_edit_as' | 'zero_a_off'
  >();

  // =========================================================================
  // SHEET 1: iOS QuickLook Positioning Diagnostic (Q01..Q10)
  // =========================================================================
  const ws1 = wb.addWorksheet('1_iOS_QuickLook_Test', {
    views: [{ state: 'frozen', ySplit: 2 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  ws1.getColumn(1).width = 8; // A: Mã
  ws1.getColumn(2).width = 30; // B: Cơ chế test
  ws1.getColumn(3).width = 34; // C: Cấu trúc XML
  ws1.getColumn(4).width = 36; // D: Mục đích đối chiếu
  ws1.getColumn(5).width = 24; // E: Khu ảnh 1
  ws1.getColumn(6).width = 24; // F: Khu ảnh 2
  ws1.getColumn(7).width = 24; // G: Khu ảnh 3

  ws1.mergeCells('A1:G1');
  const titleRow = ws1.getRow(1);
  titleRow.height = 34;
  titleRow.getCell(1).value =
    'TEST VỊ TRÍ ẢNH IPHONE ZALO (Q01-Q10): Mở trên Zalo iPhone -> ảnh nào đứng đúng ô E/F/G là cơ chế tương thích!';
  for (let c = 1; c <= 7; c += 1) {
    const cell = titleRow.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1, wrapText: true };
  }

  const hdrRow = ws1.getRow(2);
  hdrRow.height = 24;
  const hdrs = ['Mã', 'Cơ chế neo & tọa độ', 'Cấu trúc XML', 'Ghi chú đối chiếu', 'Vùng ảnh E', 'Vùng ảnh F', 'Vùng ảnh G'];
  for (let c = 1; c <= 7; c += 1) {
    const cell = hdrRow.getCell(c);
    cell.value = hdrs[c - 1];
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = CELL_BORDER;
  }

  let rowNum = 3;
  for (const tc of QUICKLOOK_CASES) {
    const isDt2Block = tc.code === 'Q09';
    const rowSpan = isDt2Block ? 3 : 1;
    const startRow = rowNum;
    const endRow = rowNum + rowSpan - 1;

    for (let r = startRow; r <= endRow; r += 1) {
      const excelRow = ws1.getRow(r);
      excelRow.height = isDt2Block ? 68 : 112;
      for (let c = 1; c <= 7; c += 1) {
        const cell = excelRow.getCell(c);
        cell.border = CELL_BORDER;
        cell.font = { name: 'Calibri', size: 10.5, color: { argb: 'FF0F172A' } };
        cell.alignment = { horizontal: c === 1 ? 'center' : 'left', vertical: 'middle', wrapText: true };
        if (c >= 5) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
        }
      }
    }

    const r0 = ws1.getRow(startRow);
    r0.getCell(1).value = tc.code;
    r0.getCell(1).font = { name: 'Calibri', size: 12, bold: true, color: { argb: tc.code === 'Q10' ? 'FFDC2626' : 'FF1D4ED8' } };
    r0.getCell(2).value = tc.title;
    r0.getCell(3).value = tc.xmlMechanism;
    r0.getCell(4).value = tc.notes;

    if (isDt2Block) {
      ws1.mergeCells(`A${startRow}:A${endRow}`);
      ws1.mergeCells(`B${startRow}:B${endRow}`);
      ws1.mergeCells(`C${startRow}:C${endRow}`);
      ws1.mergeCells(`D${startRow}:D${endRow}`);
      ws1.mergeCells(`E${startRow}:G${endRow}`);
    } else if (tc.code === 'Q08') {
      ws1.mergeCells(`E${startRow}:G${startRow}`);
    }

    const imgAsset = buildDiagnosticImageDataUrl(tc.code, tc.xmlMechanism.slice(0, 22), 'jpg', tc.accentHex);
    const imageId = wb.addImage({
      base64: imgAsset.dataUrl,
      extension: imgAsset.extension,
    });

    const rowIdx0 = startRow - 1;

    if (tc.code === 'Q03') rowModeOverrides0.set(rowIdx0, 'no_a_off');
    if (tc.code === 'Q04') rowModeOverrides0.set(rowIdx0, 'no_a_xfrm');
    if (tc.code === 'Q05') rowModeOverrides0.set(rowIdx0, 'absolute_anchor');
    if (tc.code === 'Q06') rowModeOverrides0.set(rowIdx0, 'local_a_off');
    if (tc.code === 'Q07') rowModeOverrides0.set(rowIdx0, 'strip_edit_as');
    if (tc.code === 'Q10') rowModeOverrides0.set(rowIdx0, 'zero_a_off');

    if (tc.code === 'Q01' || tc.code === 'Q03' || tc.code === 'Q05' || tc.code === 'Q07') {
      ws1.addImage(imageId, {
        tl: { nativeCol: 4, nativeColOff: 6 * EMU_PER_PX, nativeRow: rowIdx0, nativeRowOff: 6 * EMU_PER_PX },
        br: { nativeCol: 4, nativeColOff: 162 * EMU_PER_PX, nativeRow: rowIdx0, nativeRowOff: 108 * EMU_PER_PX },
        editAs: 'twoCell',
      } as unknown as Parameters<ExcelJS.Worksheet['addImage']>[1]);
    } else if (tc.code === 'Q04' || tc.code === 'Q06') {
      ws1.addImage(imageId, {
        tl: { nativeCol: 5, nativeColOff: 6 * EMU_PER_PX, nativeRow: rowIdx0, nativeRowOff: 6 * EMU_PER_PX },
        br: { nativeCol: 5, nativeColOff: 162 * EMU_PER_PX, nativeRow: rowIdx0, nativeRowOff: 108 * EMU_PER_PX },
        editAs: 'twoCell',
      } as unknown as Parameters<ExcelJS.Worksheet['addImage']>[1]);
    } else if (tc.code === 'Q02') {
      ws1.addImage(imageId, {
        tl: { nativeCol: 5, nativeColOff: 6 * EMU_PER_PX, nativeRow: rowIdx0, nativeRowOff: 6 * EMU_PER_PX },
        ext: { width: 156, height: 102 },
        editAs: 'oneCell',
      } as unknown as Parameters<ExcelJS.Worksheet['addImage']>[1]);
    } else if (tc.code === 'Q08') {
      for (let sub = 0; sub < 3; sub += 1) {
        const subAsset = buildDiagnosticImageDataUrl(`Q08-${sub + 1}`, 'GLOBAL a:off', 'jpg', tc.accentHex);
        const subId = wb.addImage({ base64: subAsset.dataUrl, extension: subAsset.extension });
        ws1.addImage(subId, {
          tl: { nativeCol: 4 + sub, nativeColOff: 8 * EMU_PER_PX, nativeRow: rowIdx0, nativeRowOff: 8 * EMU_PER_PX },
          br: { nativeCol: 4 + sub, nativeColOff: 160 * EMU_PER_PX, nativeRow: rowIdx0, nativeRowOff: 106 * EMU_PER_PX },
          editAs: 'oneCell',
        } as unknown as Parameters<ExcelJS.Worksheet['addImage']>[1]);
      }
    } else if (tc.code === 'Q09') {
      ws1.addImage(imageId, {
        tl: { nativeCol: 5, nativeColOff: 10 * EMU_PER_PX, nativeRow: rowIdx0 + 1, nativeRowOff: 6 * EMU_PER_PX },
        ext: { width: 160, height: 104 },
        editAs: 'oneCell',
      } as unknown as Parameters<ExcelJS.Worksheet['addImage']>[1]);
    } else if (tc.code === 'Q10') {
      ws1.addImage(imageId, {
        tl: { nativeCol: 6, nativeColOff: 6 * EMU_PER_PX, nativeRow: rowIdx0, nativeRowOff: 6 * EMU_PER_PX },
        br: { nativeCol: 6, nativeColOff: 162 * EMU_PER_PX, nativeRow: rowIdx0, nativeRowOff: 108 * EMU_PER_PX },
        editAs: 'twoCell',
      } as unknown as Parameters<ExcelJS.Worksheet['addImage']>[1]);
    }

    rowNum += rowSpan;
  }

  // =========================================================================
  // SHEET 2: Randomized Bombardment Stress Grid (R01..R18) with Global <a:off>
  // =========================================================================
  const ws2 = wb.addWorksheet('2_Stress_Ngau_Nhien', {
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  for (let c = 1; c <= 6; c += 1) {
    ws2.getColumn(c).width = 24;
  }
  ws2.getColumn(7).width = 4;
  ws2.getColumn(8).width = 8;
  ws2.getColumn(9).width = 14;
  ws2.getColumn(10).width = 18;
  ws2.getColumn(11).width = 34;

  ws2.mergeCells('A1:K1');
  const s2Title = ws2.getRow(1);
  s2Title.height = 30;
  s2Title.getCell(1).value =
    'STRESS TEST NGẪU NHIÊN (R01-R18) ĐÃ VÁ TỌA ĐỘ GLOBAL <a:off>: Kiểm tra đồng thời 18 ảnh trên Zalo iPhone & Laptop';
  for (let c = 1; c <= 11; c += 1) {
    const cell = s2Title.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    cell.font = { name: 'Calibri', size: 11.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  }

  for (let r = 2; r <= 24; r += 1) {
    const row = ws2.getRow(r);
    row.height = 84;
    for (let c = 1; c <= 6; c += 1) {
      const cell = row.getCell(c);
      cell.border = CELL_BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    }
  }

  const legHdr = ws2.getRow(2);
  legHdr.height = 24;
  ['Mã', 'Ô đích', 'Định dạng', 'Kiểu neo ngẫu nhiên'].forEach((lbl, idx) => {
    const cell = legHdr.getCell(8 + idx);
    cell.value = lbl;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    cell.font = { name: 'Calibri', size: 10.5, bold: true };
    cell.border = CELL_BORDER;
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  const rand = seededRandom(Date.now() & 0xffffffff);
  const formats: DiagnosticImageFormat[] = ['jpg', 'jpeg', 'png_opaque', 'png_alpha', 'gif'];
  const anchorVariants = [
    'twoCell(twoCell)',
    'twoCell(oneCell)',
    'oneCell(oneCell)',
    'oneCell(absolute)',
    'merged_subcell_oneCell',
    'cross_2col_twoCell',
  ] as const;

  const mergedBlocks = [
    { r1: 3, c1: 1, r2: 4, c2: 2 },
    { r1: 7, c1: 4, r2: 8, c2: 6 },
    { r1: 11, c1: 2, r2: 13, c2: 4 },
    { r1: 16, c1: 1, r2: 17, c2: 3 },
    { r1: 19, c1: 4, r2: 21, c2: 6 },
  ];
  for (const b of mergedBlocks) {
    const colLetter = (n: number) => String.fromCharCode(64 + n);
    ws2.mergeCells(`${colLetter(b.c1)}${b.r1}:${colLetter(b.c2)}${b.r2}`);
  }

  const candidateSlots: Array<{ row1: number; col1: number; isMergedSub?: boolean }> = [
    { row1: 2, col1: 1 },
    { row1: 2, col1: 3 },
    { row1: 2, col1: 5 },
    { row1: 4, col1: 2, isMergedSub: true },
    { row1: 5, col1: 4 },
    { row1: 6, col1: 1 },
    { row1: 6, col1: 5 },
    { row1: 8, col1: 5, isMergedSub: true },
    { row1: 9, col1: 2 },
    { row1: 10, col1: 4 },
    { row1: 12, col1: 3, isMergedSub: true },
    { row1: 14, col1: 1 },
    { row1: 14, col1: 5 },
    { row1: 17, col1: 2, isMergedSub: true },
    { row1: 18, col1: 4 },
    { row1: 20, col1: 5, isMergedSub: true },
    { row1: 22, col1: 1 },
    { row1: 23, col1: 3 },
  ];

  for (let i = candidateSlots.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [candidateSlots[i], candidateSlots[j]] = [candidateSlots[j], candidateSlots[i]];
  }

  for (let i = 0; i < 18; i += 1) {
    const code = `R${String(i + 1).padStart(2, '0')}`;
    const slot = candidateSlots[i];
    const fmt = formats[Math.floor(rand() * formats.length)];
    const anchor = slot.isMergedSub
      ? 'merged_subcell_oneCell'
      : anchorVariants[Math.floor(rand() * 4)];

    const asset = buildDiagnosticImageDataUrl(code, fmt.toUpperCase(), fmt, '#DC2626');
    const imgId = wb.addImage({ base64: asset.dataUrl, extension: asset.extension });
    if (fmt === 'jpeg') {
      keepJpegImageNumbers.add(Number(imgId) + 1);
    }

    const col0 = slot.col1 - 1;
    const row0 = slot.row1 - 1;
    const offX = 4 + Math.floor(rand() * 14);
    const offY = 4 + Math.floor(rand() * 10);

    if (
      anchor === 'oneCell(oneCell)' ||
      anchor === 'oneCell(absolute)' ||
      anchor === 'merged_subcell_oneCell'
    ) {
      ws2.addImage(imgId, {
        tl: { nativeCol: col0, nativeColOff: offX * EMU_PER_PX, nativeRow: row0, nativeRowOff: offY * EMU_PER_PX },
        ext: { width: 140, height: 90 },
        editAs: anchor === 'oneCell(absolute)' ? 'absolute' : 'oneCell',
      } as unknown as Parameters<ExcelJS.Worksheet['addImage']>[1]);
    } else if (anchor === 'cross_2col_twoCell') {
      ws2.addImage(imgId, {
        tl: { nativeCol: col0, nativeColOff: offX * EMU_PER_PX, nativeRow: row0, nativeRowOff: offY * EMU_PER_PX },
        br: {
          nativeCol: Math.min(5, col0 + 1),
          nativeColOff: 90 * EMU_PER_PX,
          nativeRow: row0,
          nativeRowOff: (offY + 90) * EMU_PER_PX,
        },
        editAs: 'twoCell',
      } as unknown as Parameters<ExcelJS.Worksheet['addImage']>[1]);
    } else {
      ws2.addImage(imgId, {
        tl: { nativeCol: col0, nativeColOff: offX * EMU_PER_PX, nativeRow: row0, nativeRowOff: offY * EMU_PER_PX },
        br: {
          nativeCol: col0,
          nativeColOff: (offX + 140) * EMU_PER_PX,
          nativeRow: row0,
          nativeRowOff: (offY + 90) * EMU_PER_PX,
        },
        editAs: anchor === 'twoCell(oneCell)' ? 'oneCell' : 'twoCell',
      } as unknown as Parameters<ExcelJS.Worksheet['addImage']>[1]);
    }

    const colLetter = String.fromCharCode(64 + slot.col1);
    const legRow = ws2.getRow(3 + i);
    legRow.getCell(8).value = code;
    legRow.getCell(9).value = `${colLetter}${slot.row1}`;
    legRow.getCell(10).value = fmt;
    legRow.getCell(11).value = anchor;
    for (let c = 8; c <= 11; c += 1) {
      const cell = legRow.getCell(c);
      cell.border = CELL_BORDER;
      cell.font = { name: 'Calibri', size: 10, bold: c === 8 };
      cell.alignment = { horizontal: c <= 9 ? 'center' : 'left', vertical: 'middle' };
    }
  }

  const rawBuffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  return patchDiagnosticWorkbookBuffer(rawBuffer, {
    keepJpegImageNumbers,
    rowModeOverrides0,
  });
}
