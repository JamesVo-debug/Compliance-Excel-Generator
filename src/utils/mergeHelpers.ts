import { FindingRow } from '../types/report';

export interface RowMergeMeta {
  /** Number of rows spanned vertically for Col A (0 means covered by an earlier merge) */
  categorySpan: number;
  /** Number of rows spanned vertically for Col B (0 means covered by an earlier merge) */
  areaSpan: number;
  /** Whether this row inherits Col A from the row immediately above */
  isMergedCategoryContinuation: boolean;
  /** Whether this row inherits Col B from the row immediately above */
  isMergedAreaContinuation: boolean;
  /** Sequential index of the current Khu vực band (increments when Khu vực changes) */
  areaBandIndex: number;
  /** True if this is the final row of the current Khu vực band and another row follows */
  isAreaBandEnd: boolean;
}

/**
 * Computes vertical merge spans independently for Col A (Phân loại) and Col B (Khu vực)
 * within a single ReportSection, plus Area Band navigation metadata for color-coding.
 * Never merges blank cells or across sections.
 */
export function computeSectionMergeSpans(rows: FindingRow[]): RowMergeMeta[] {
  const result: RowMergeMeta[] = rows.map(() => ({
    categorySpan: 1,
    areaSpan: 1,
    isMergedCategoryContinuation: false,
    isMergedAreaContinuation: false,
    areaBandIndex: 0,
    isAreaBandEnd: false,
  }));

  // 1) Col A (Phân loại) consecutive merges
  let catStartIdx = 0;
  while (catStartIdx < rows.length) {
    const cat = rows[catStartIdx].category.trim();
    if (!cat) {
      catStartIdx += 1;
      continue;
    }

    let catEndIdx = catStartIdx;
    while (
      catEndIdx + 1 < rows.length &&
      rows[catEndIdx + 1].category.trim().toLowerCase() === cat.toLowerCase()
    ) {
      catEndIdx += 1;
    }

    const catLen = catEndIdx - catStartIdx + 1;
    result[catStartIdx].categorySpan = catLen;
    for (let k = catStartIdx + 1; k <= catEndIdx; k += 1) {
      result[k].categorySpan = 0;
      result[k].isMergedCategoryContinuation = true;
    }

    catStartIdx = catEndIdx + 1;
  }

  // 2) Col B (Khu vực) consecutive merges & Area Band indices
  let areaStartIdx = 0;
  let bandCounter = 0;
  while (areaStartIdx < rows.length) {
    const area = rows[areaStartIdx].area.trim();
    if (!area) {
      result[areaStartIdx].areaBandIndex = bandCounter;
      if (areaStartIdx < rows.length - 1) {
        result[areaStartIdx].isAreaBandEnd = true;
      }
      bandCounter += 1;
      areaStartIdx += 1;
      continue;
    }

    let areaEndIdx = areaStartIdx;
    while (
      areaEndIdx + 1 < rows.length &&
      rows[areaEndIdx + 1].area.trim().toLowerCase() === area.toLowerCase()
    ) {
      areaEndIdx += 1;
    }

    const areaLen = areaEndIdx - areaStartIdx + 1;
    result[areaStartIdx].areaSpan = areaLen;
    result[areaStartIdx].areaBandIndex = bandCounter;
    for (let m = areaStartIdx + 1; m <= areaEndIdx; m += 1) {
      result[m].areaSpan = 0;
      result[m].isMergedAreaContinuation = true;
      result[m].areaBandIndex = bandCounter;
    }
    if (areaEndIdx < rows.length - 1) {
      result[areaEndIdx].isAreaBandEnd = true;
    }

    bandCounter += 1;
    areaStartIdx = areaEndIdx + 1;
  }

  return result;
}

/**
 * Sorts rows inside a section so all issues in the same Khu vực (Area) are clustered together,
 * and within each Area, issues sharing the same Phân loại (Category) stay adjacent.
 */
export function groupRowsByAreaAndCategory(rows: FindingRow[]): FindingRow[] {
  const areaOrder: string[] = [];
  const categoryOrderByArea = new Map<string, string[]>();

  for (const row of rows) {
    const areaKey = row.area.trim().toLowerCase();
    const catKey = row.category.trim().toLowerCase();
    if (!areaOrder.includes(areaKey)) {
      areaOrder.push(areaKey);
    }
    const cats = categoryOrderByArea.get(areaKey) ?? [];
    if (!cats.includes(catKey)) {
      cats.push(catKey);
      categoryOrderByArea.set(areaKey, cats);
    }
  }

  // Push blank-area rows to the end so named areas stay cleanly together at the top
  const nonEmptyAreas = areaOrder.filter((a) => a !== '');
  if (areaOrder.includes('')) {
    nonEmptyAreas.push('');
  }

  const grouped: FindingRow[] = [];
  for (const areaKey of nonEmptyAreas) {
    const cats = categoryOrderByArea.get(areaKey) ?? [];
    for (const catKey of cats) {
      for (const row of rows) {
        if (
          row.area.trim().toLowerCase() === areaKey &&
          row.category.trim().toLowerCase() === catKey
        ) {
          grouped.push(row);
        }
      }
    }
  }

  return grouped;
}

/**
 * Legacy helper preserved for backwards compatibility (routes to Area-first grouping).
 */
export function groupRowsByCategoryAndArea(rows: FindingRow[]): FindingRow[] {
  return groupRowsByAreaAndCategory(rows);
}

/**
 * Returns rows ordered for preview/export according to whether automatic Area clustering is active.
 */
export function getSectionRowsForRender(
  rows: FindingRow[],
  groupByArea: boolean,
): FindingRow[] {
  if (!groupByArea || rows.length <= 1) return rows;
  return groupRowsByAreaAndCategory(rows);
}
