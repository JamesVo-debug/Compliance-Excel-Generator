import { CroppedImage, ReportSection } from '../types/report';

export type CrossRowImageMode = 'shift' | 'swap' | 'move';

export interface CrossRowImageSource {
  sectionId: string;
  rowId: string;
  imgId: string;
}

export interface CrossRowImageTarget {
  sectionId: string;
  rowId: string;
  targetImgId?: string;
}

export interface CrossRowTransferResult {
  sections: ReportSection[];
  changed: boolean;
  error?: string;
}

/**
 * Transfers, swaps, or insert-shifts an image across finding rows in the report.
 * - 'shift': Inserts source image into target row and shifts displaced images along all intermediate rows.
 * - 'swap': Swaps source image with target image (defaults to index 0 if targetImgId is omitted).
 * - 'move': Moves source image to target row (up to 3 images per row).
 */
export function transferImageBetweenRows(
  sections: ReportSection[],
  mode: CrossRowImageMode,
  source: CrossRowImageSource,
  target: CrossRowImageTarget,
): CrossRowTransferResult {
  const clonedSections: ReportSection[] = sections.map((sec) => ({
    ...sec,
    rows: sec.rows.map((row) => ({
      ...row,
      images: [...row.images],
    })),
  }));

  const flatRows = clonedSections.flatMap((sec) =>
    sec.rows.map((row) => ({ sectionId: sec.id, row })),
  );

  const srcFlatIdx = flatRows.findIndex(
    (entry) => entry.sectionId === source.sectionId && entry.row.id === source.rowId,
  );
  const tgtFlatIdx = flatRows.findIndex(
    (entry) => entry.sectionId === target.sectionId && entry.row.id === target.rowId,
  );

  if (srcFlatIdx === -1 || tgtFlatIdx === -1) {
    return { sections, changed: false };
  }

  const srcRow = flatRows[srcFlatIdx].row;
  const tgtRow = flatRows[tgtFlatIdx].row;

  const srcImgIdx = srcRow.images.findIndex((im) => im.id === source.imgId);
  if (srcImgIdx === -1) {
    return { sections, changed: false };
  }

  if (mode === 'swap') {
    const tgtImgIdx = target.targetImgId
      ? tgtRow.images.findIndex((im) => im.id === target.targetImgId)
      : 0;

    if (srcRow.id === tgtRow.id) {
      if (tgtImgIdx < 0 || tgtImgIdx >= tgtRow.images.length || tgtImgIdx === srcImgIdx) {
        return { sections, changed: false };
      }
      const temp = srcRow.images[srcImgIdx];
      srcRow.images[srcImgIdx] = srcRow.images[tgtImgIdx];
      srcRow.images[tgtImgIdx] = temp;
      return { sections: clonedSections, changed: true };
    }

    if (tgtRow.images.length === 0 || tgtImgIdx < 0 || tgtImgIdx >= tgtRow.images.length) {
      // Target has no image to swap with; fall back to a clean move
      const [moved] = srcRow.images.splice(srcImgIdx, 1);
      tgtRow.images.push(moved);
      return { sections: clonedSections, changed: true };
    }

    const srcImg = srcRow.images[srcImgIdx];
    const tgtImg = tgtRow.images[tgtImgIdx];
    srcRow.images[srcImgIdx] = tgtImg;
    tgtRow.images[tgtImgIdx] = srcImg;
    return { sections: clonedSections, changed: true };
  }

  if (srcRow.id === tgtRow.id) {
    return { sections, changed: false };
  }

  if (mode === 'move') {
    if (tgtRow.images.length >= 3) {
      return {
        sections,
        changed: false,
        error: 'Dòng đích đã có đủ 3 ảnh. Hãy chọn Chèn & đẩy ảnh hoặc Hoán đổi.',
      };
    }
    const [moved] = srcRow.images.splice(srcImgIdx, 1);
    tgtRow.images.push(moved);
    return { sections: clonedSections, changed: true };
  }

  // mode === 'shift'
  if (tgtRow.images.length === 0) {
    // Target is empty, so nothing to push — simple move
    const [moved] = srcRow.images.splice(srcImgIdx, 1);
    tgtRow.images.push(moved);
    return { sections: clonedSections, changed: true };
  }

  const [movedImg] = srcRow.images.splice(srcImgIdx, 1);
  let carry: CroppedImage = movedImg;

  if (srcFlatIdx > tgtFlatIdx) {
    // Moving image UP (e.g., #9 -> #4): push displaced images DOWN (#4 -> #5 -> ... -> #9)
    for (let i = tgtFlatIdx; i < srcFlatIdx; i++) {
      const rowImgs = flatRows[i].row.images;
      rowImgs.unshift(carry);
      const popped = rowImgs.pop();
      if (popped) {
        carry = popped;
      }
    }
    srcRow.images.splice(Math.min(srcImgIdx, srcRow.images.length), 0, carry);
  } else {
    // Moving image DOWN (e.g., #4 -> #9): pull displaced images UP (#5 -> #4, ..., #9 -> #8)
    for (let i = tgtFlatIdx; i > srcFlatIdx; i--) {
      const rowImgs = flatRows[i].row.images;
      rowImgs.push(carry);
      const shifted = rowImgs.shift();
      if (shifted) {
        carry = shifted;
      }
    }
    srcRow.images.splice(Math.min(srcImgIdx, srcRow.images.length), 0, carry);
  }

  return { sections: clonedSections, changed: true };
}
