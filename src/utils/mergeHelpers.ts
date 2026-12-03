import { FindingRow } from '../types/report';

export interface RowMergeMeta {
  /** Number of rows spanned vertically for Col A (0 means covered by an earlier merge) */
  categorySpan: number;
  /** Number of rows spanned vertically for Col B (0 means covered by an earlier merge) */
  areaSpan: number;
  /** Whether this row inherits Col A from the row immediately above */
  isMergedCategoryContinuation: boolean;
  /** Whether this row inherits Col B from the row immediately above within the same category */
  isMergedAreaContinuation: boolean;
}

/**
 * Computes vertical merge spans for Col A (Phân loại) and Col B (Khu vực)
 * within a single ReportSection. Never merges blank cells or across sections.
 */
export function computeSectionMergeSpans(rows: FindingRow[]): RowMergeMeta[] {
  const result: RowMergeMeta[] = rows.map(() => ({
    categorySpan: 1,
    areaSpan: 1,
    isMergedCategoryContinuation: false,
    isMergedAreaContinuation: false,
  }));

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
      rows[catEndIdx + 1].category.trim() === cat
    ) {
      catEndIdx += 1;
    }

    const catLen = catEndIdx - catStartIdx + 1;
    result[catStartIdx].categorySpan = catLen;
    for (let k = catStartIdx + 1; k <= catEndIdx; k += 1) {
      result[k].categorySpan = 0;
      result[k].isMergedCategoryContinuation = true;
    }

    // Compute Col B (Khu vực) spans strictly within [catStartIdx, catEndIdx]
    let areaStartIdx = catStartIdx;
    while (areaStartIdx <= catEndIdx) {
      const area = rows[areaStartIdx].area.trim();
      if (!area) {
        areaStartIdx += 1;
        continue;
      }

      let areaEndIdx = areaStartIdx;
      while (
        areaEndIdx + 1 <= catEndIdx &&
        rows[areaEndIdx + 1].area.trim() === area
      ) {
        areaEndIdx += 1;
      }

      const areaLen = areaEndIdx - areaStartIdx + 1;
      result[areaStartIdx].areaSpan = areaLen;
      for (let m = areaStartIdx + 1; m <= areaEndIdx; m += 1) {
        result[m].areaSpan = 0;
        result[m].isMergedAreaContinuation = true;
      }

      areaStartIdx = areaEndIdx + 1;
    }

    catStartIdx = catEndIdx + 1;
  }

  return result;
}

/**
 * Sorts rows inside a section so rows sharing the same Phân loại and Khu vực
 * are clustered consecutively, maximizing clean Excel vertical merges.
 */
export function groupRowsByCategoryAndArea(rows: FindingRow[]): FindingRow[] {
  const categoryOrder: string[] = [];
  const areaOrderByCategory = new Map<string, string[]>();

  for (const row of rows) {
    const cat = row.category.trim();
    const area = row.area.trim();
    if (!categoryOrder.includes(cat)) {
      categoryOrder.push(cat);
    }
    const areas = areaOrderByCategory.get(cat) ?? [];
    if (!areas.includes(area)) {
      areas.push(area);
      areaOrderByCategory.set(cat, areas);
    }
  }

  const grouped: FindingRow[] = [];
  for (const cat of categoryOrder) {
    const areas = areaOrderByCategory.get(cat) ?? [];
    for (const area of areas) {
      for (const row of rows) {
        if (row.category.trim() === cat && row.area.trim() === area) {
          grouped.push(row);
        }
      }
    }
  }

  return grouped;
}
