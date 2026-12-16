export interface CategoryColorStyle {
  bgHex: string;
  textHex: string;
  argbBg: string;
  argbText: string;
}

export interface AreaBandColorStyle {
  colBBgHex: string;
  colBTextHex: string;
  rowTintHex: string;
  argbColBBg: string;
  argbColBText: string;
  argbRowTint: string;
}

const CATEGORY_SEMANTIC_COLORS: Array<{
  keywords: string[];
  style: CategoryColorStyle;
}> = [
  {
    keywords: ['pccc', 'cháy', 'chay', 'chữa cháy'],
    style: {
      bgHex: '#FEE2E2',
      textHex: '#991B1B',
      argbBg: 'FFFEE2E2',
      argbText: 'FF991B1B',
    },
  },
  {
    keywords: ['an toàn', 'an toan', 'atld', 'bảo hộ'],
    style: {
      bgHex: '#FFEDD5',
      textHex: '#9A3412',
      argbBg: 'FFFFEDD5',
      argbText: 'FF9A3412',
    },
  },
  {
    keywords: ['điện', 'dien'],
    style: {
      bgHex: '#FEF9C3',
      textHex: '#854D0E',
      argbBg: 'FFFEF9C3',
      argbText: 'FF854D0E',
    },
  },
  {
    keywords: ['hành chánh', 'hanh chanh', 'hành chính', 'hanh chinh', 'hc'],
    style: {
      bgHex: '#E2E8F0',
      textHex: '#1E293B',
      argbBg: 'FFE2E8F0',
      argbText: 'FF1E293B',
    },
  },
  {
    keywords: ['vệ sinh', 've sinh', '5s'],
    style: {
      bgHex: '#D1FAE5',
      textHex: '#065F46',
      argbBg: 'FFD1FAE5',
      argbText: 'FF065F46',
    },
  },
  {
    keywords: ['y tế', 'y te'],
    style: {
      bgHex: '#CFFAFE',
      textHex: '#155E75',
      argbBg: 'FFCFFAFE',
      argbText: 'FF155E75',
    },
  },
  {
    keywords: ['it', 'mạng', 'camera'],
    style: {
      bgHex: '#E0E7FF',
      textHex: '#3730A3',
      argbBg: 'FFE0E7FF',
      argbText: 'FF3730A3',
    },
  },
  {
    keywords: ['c-tpat', 'ctpat', 'an ninh'],
    style: {
      bgHex: '#F3E8FF',
      textHex: '#6B21A8',
      argbBg: 'FFF3E8FF',
      argbText: 'FF6B21A8',
    },
  },
];

const CATEGORY_FALLBACK_PALETTE: CategoryColorStyle[] = [
  { bgHex: '#F1F5F9', textHex: '#334155', argbBg: 'FFF1F5F9', argbText: 'FF334155' },
  { bgHex: '#ECFCCB', textHex: '#3F6212', argbBg: 'FFECFCCB', argbText: 'FF3F6212' },
  { bgHex: '#FCE7F3', textHex: '#9D174D', argbBg: 'FFFCE7F3', argbText: 'FF9D174D' },
  { bgHex: '#E0F2FE', textHex: '#075985', argbBg: 'FFE0F2FE', argbText: 'FF075985' },
];

export function getCategoryColorStyle(category: string): CategoryColorStyle {
  const norm = category.trim().toLowerCase();
  if (!norm) {
    return {
      bgHex: '#FFFFFF',
      textHex: '#000000',
      argbBg: 'FFFFFFFF',
      argbText: 'FF000000',
    };
  }

  for (const entry of CATEGORY_SEMANTIC_COLORS) {
    if (entry.keywords.some((kw) => norm === kw || norm.includes(kw))) {
      return entry.style;
    }
  }

  let hash = 0;
  for (let i = 0; i < norm.length; i += 1) {
    hash = (hash * 31 + norm.charCodeAt(i)) >>> 0;
  }
  return CATEGORY_FALLBACK_PALETTE[hash % CATEGORY_FALLBACK_PALETTE.length];
}

const AREA_BAND_PALETTE: AreaBandColorStyle[] = [
  {
    colBBgHex: '#E0F2FE',
    colBTextHex: '#075985',
    rowTintHex: '#F8FCFF',
    argbColBBg: 'FFE0F2FE',
    argbColBText: 'FF075985',
    argbRowTint: 'FFF8FCFF',
  },
  {
    colBBgHex: '#DCFCE7',
    colBTextHex: '#166534',
    rowTintHex: '#F7FEF9',
    argbColBBg: 'FFDCFCE7',
    argbColBText: 'FF166534',
    argbRowTint: 'FFF7FEF9',
  },
  {
    colBBgHex: '#FEF3C7',
    colBTextHex: '#92400E',
    rowTintHex: '#FFFDF5',
    argbColBBg: 'FFFEF3C7',
    argbColBText: 'FF92400E',
    argbRowTint: 'FFFFFDF5',
  },
  {
    colBBgHex: '#EDE9FE',
    colBTextHex: '#5B21B6',
    rowTintHex: '#FAF8FF',
    argbColBBg: 'FFEDE9FE',
    argbColBText: 'FF5B21B6',
    argbRowTint: 'FFFAF8FF',
  },
  {
    colBBgHex: '#FFE4E6',
    colBTextHex: '#9F1239',
    rowTintHex: '#FFF9FA',
    argbColBBg: 'FFFFE4E6',
    argbColBText: 'FF9F1239',
    argbRowTint: 'FFFFF9FA',
  },
  {
    colBBgHex: '#CCFBF1',
    colBTextHex: '#115E59',
    rowTintHex: '#F5FEFC',
    argbColBBg: 'FFCCFBF1',
    argbColBText: 'FF115E59',
    argbRowTint: 'FFF5FEFC',
  },
];

export function getAreaBandColorStyle(
  areaBandIndex: number,
  area: string,
): AreaBandColorStyle {
  if (!area.trim()) {
    return {
      colBBgHex: '#FFFFFF',
      colBTextHex: '#000000',
      rowTintHex: '#FFFFFF',
      argbColBBg: 'FFFFFFFF',
      argbColBText: 'FF000000',
      argbRowTint: 'FFFFFFFF',
    };
  }
  const idx = Math.abs(areaBandIndex) % AREA_BAND_PALETTE.length;
  return AREA_BAND_PALETTE[idx];
}

export type ZoneColorTone = 'sky' | 'emerald' | 'amber' | 'violet' | 'rose';

const DT1_GROUP_TONES: Record<string, ZoneColorTone> = {
  t1_sx: 'sky',
  t1_kho_hc: 'emerald',
  t1_phutro: 'amber',
  t2: 'violet',
};

const TONE_ORDER: ZoneColorTone[] = ['sky', 'emerald', 'amber', 'violet', 'rose'];

export function resolveZoneColorTone(areaOrZoneName: string, groupId?: string): ZoneColorTone {
  if (groupId && DT1_GROUP_TONES[groupId]) {
    return DT1_GROUP_TONES[groupId];
  }
  const clean = areaOrZoneName.trim().toLowerCase();
  if (!clean) return 'sky';
  let hash = 0;
  for (let i = 0; i < clean.length; i += 1) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  return TONE_ORDER[hash % TONE_ORDER.length];
}

interface ZoneToneStyleSet {
  groupHeaderDot: string;
  groupHeaderText: string;
  dropdownIdle: string;
  dropdownActive: string;
  dropdownBadgeIdle: string;
  dropdownBadgeActive: string;
  chipIdle: string;
  chipActive: string;
  chipBadgeIdle: string;
  chipBadgeActive: string;
}

const ZONE_TONE_STYLES: Record<ZoneColorTone, ZoneToneStyleSet> = {
  sky: {
    groupHeaderDot: 'bg-sky-400/80 dark:bg-sky-400/70',
    groupHeaderText: 'text-sky-800/75 dark:text-sky-300/75',
    dropdownIdle:
      'border-l-2 border-l-sky-300/60 bg-sky-50/35 text-slate-700 hover:border-l-sky-600 hover:bg-sky-100 hover:text-slate-950 dark:border-l-sky-700/50 dark:bg-sky-950/15 dark:text-slate-300 dark:hover:border-l-sky-400 dark:hover:bg-sky-900/60 dark:hover:text-white',
    dropdownActive:
      'border-l-4 border-l-sky-600 bg-sky-100/95 font-semibold text-sky-950 dark:border-l-sky-400 dark:bg-sky-900/75 dark:text-white',
    dropdownBadgeIdle:
      'bg-sky-100/65 text-sky-800/75 group-hover/zone:bg-sky-200 group-hover/zone:text-sky-950 dark:bg-sky-900/40 dark:text-sky-300/80 dark:group-hover/zone:bg-sky-800 dark:group-hover/zone:text-white',
    dropdownBadgeActive:
      'bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950',
    chipIdle:
      'border-sky-200/70 bg-sky-50/40 text-slate-700 hover:border-sky-400 hover:bg-sky-100 hover:text-slate-950 hover:shadow-2xs dark:border-sky-900/50 dark:bg-sky-950/20 dark:text-slate-300 dark:hover:border-sky-500 dark:hover:bg-sky-900/60 dark:hover:text-white',
    chipActive:
      'border-sky-700 bg-sky-700 text-white shadow-2xs dark:border-sky-400 dark:bg-sky-500 dark:text-slate-950',
    chipBadgeIdle:
      'text-sky-700/70 dark:text-sky-300/70',
    chipBadgeActive:
      'text-white/90 dark:text-slate-950/85',
  },
  emerald: {
    groupHeaderDot: 'bg-emerald-400/80 dark:bg-emerald-400/70',
    groupHeaderText: 'text-emerald-800/75 dark:text-emerald-300/75',
    dropdownIdle:
      'border-l-2 border-l-emerald-300/60 bg-emerald-50/35 text-slate-700 hover:border-l-emerald-600 hover:bg-emerald-100 hover:text-slate-950 dark:border-l-emerald-700/50 dark:bg-emerald-950/15 dark:text-slate-300 dark:hover:border-l-emerald-400 dark:hover:bg-emerald-900/60 dark:hover:text-white',
    dropdownActive:
      'border-l-4 border-l-emerald-600 bg-emerald-100/95 font-semibold text-emerald-950 dark:border-l-emerald-400 dark:bg-emerald-900/75 dark:text-white',
    dropdownBadgeIdle:
      'bg-emerald-100/65 text-emerald-800/75 group-hover/zone:bg-emerald-200 group-hover/zone:text-emerald-950 dark:bg-emerald-900/40 dark:text-emerald-300/80 dark:group-hover/zone:bg-emerald-800 dark:group-hover/zone:text-white',
    dropdownBadgeActive:
      'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950',
    chipIdle:
      'border-emerald-200/70 bg-emerald-50/40 text-slate-700 hover:border-emerald-400 hover:bg-emerald-100 hover:text-slate-950 hover:shadow-2xs dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-slate-300 dark:hover:border-emerald-500 dark:hover:bg-emerald-900/60 dark:hover:text-white',
    chipActive:
      'border-emerald-700 bg-emerald-700 text-white shadow-2xs dark:border-emerald-400 dark:bg-emerald-500 dark:text-slate-950',
    chipBadgeIdle:
      'text-emerald-700/70 dark:text-emerald-300/70',
    chipBadgeActive:
      'text-white/90 dark:text-slate-950/85',
  },
  amber: {
    groupHeaderDot: 'bg-amber-400/80 dark:bg-amber-400/70',
    groupHeaderText: 'text-amber-800/75 dark:text-amber-300/75',
    dropdownIdle:
      'border-l-2 border-l-amber-300/60 bg-amber-50/35 text-slate-700 hover:border-l-amber-600 hover:bg-amber-100 hover:text-slate-950 dark:border-l-amber-700/50 dark:bg-amber-950/15 dark:text-slate-300 dark:hover:border-l-amber-400 dark:hover:bg-amber-900/60 dark:hover:text-white',
    dropdownActive:
      'border-l-4 border-l-amber-600 bg-amber-100/95 font-semibold text-amber-950 dark:border-l-amber-400 dark:bg-amber-900/75 dark:text-white',
    dropdownBadgeIdle:
      'bg-amber-100/65 text-amber-800/75 group-hover/zone:bg-amber-200 group-hover/zone:text-amber-950 dark:bg-amber-900/40 dark:text-amber-300/80 dark:group-hover/zone:bg-amber-800 dark:group-hover/zone:text-white',
    dropdownBadgeActive:
      'bg-amber-600 text-white dark:bg-amber-500 dark:text-slate-950',
    chipIdle:
      'border-amber-200/70 bg-amber-50/40 text-slate-700 hover:border-amber-400 hover:bg-amber-100 hover:text-slate-950 hover:shadow-2xs dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-slate-300 dark:hover:border-amber-500 dark:hover:bg-amber-900/60 dark:hover:text-white',
    chipActive:
      'border-amber-700 bg-amber-700 text-white shadow-2xs dark:border-amber-400 dark:bg-amber-500 dark:text-slate-950',
    chipBadgeIdle:
      'text-amber-700/70 dark:text-amber-300/70',
    chipBadgeActive:
      'text-white/90 dark:text-slate-950/85',
  },
  violet: {
    groupHeaderDot: 'bg-violet-400/80 dark:bg-violet-400/70',
    groupHeaderText: 'text-violet-800/75 dark:text-violet-300/75',
    dropdownIdle:
      'border-l-2 border-l-violet-300/60 bg-violet-50/35 text-slate-700 hover:border-l-violet-600 hover:bg-violet-100 hover:text-slate-950 dark:border-l-violet-700/50 dark:bg-violet-950/15 dark:text-slate-300 dark:hover:border-l-violet-400 dark:hover:bg-violet-900/60 dark:hover:text-white',
    dropdownActive:
      'border-l-4 border-l-violet-600 bg-violet-100/95 font-semibold text-violet-950 dark:border-l-violet-400 dark:bg-violet-900/75 dark:text-white',
    dropdownBadgeIdle:
      'bg-violet-100/65 text-violet-800/75 group-hover/zone:bg-violet-200 group-hover/zone:text-violet-950 dark:bg-violet-900/40 dark:text-violet-300/80 dark:group-hover/zone:bg-violet-800 dark:group-hover/zone:text-white',
    dropdownBadgeActive:
      'bg-violet-600 text-white dark:bg-violet-500 dark:text-slate-950',
    chipIdle:
      'border-violet-200/70 bg-violet-50/40 text-slate-700 hover:border-violet-400 hover:bg-violet-100 hover:text-slate-950 hover:shadow-2xs dark:border-violet-900/50 dark:bg-violet-950/20 dark:text-slate-300 dark:hover:border-violet-500 dark:hover:bg-violet-900/60 dark:hover:text-white',
    chipActive:
      'border-violet-700 bg-violet-700 text-white shadow-2xs dark:border-violet-400 dark:bg-violet-500 dark:text-slate-950',
    chipBadgeIdle:
      'text-violet-700/70 dark:text-violet-300/70',
    chipBadgeActive:
      'text-white/90 dark:text-slate-950/85',
  },
  rose: {
    groupHeaderDot: 'bg-rose-400/80 dark:bg-rose-400/70',
    groupHeaderText: 'text-rose-800/75 dark:text-rose-300/75',
    dropdownIdle:
      'border-l-2 border-l-rose-300/60 bg-rose-50/35 text-slate-700 hover:border-l-rose-600 hover:bg-rose-100 hover:text-slate-950 dark:border-l-rose-700/50 dark:bg-rose-950/15 dark:text-slate-300 dark:hover:border-l-rose-400 dark:hover:bg-rose-900/60 dark:hover:text-white',
    dropdownActive:
      'border-l-4 border-l-rose-600 bg-rose-100/95 font-semibold text-rose-950 dark:border-l-rose-400 dark:bg-rose-900/75 dark:text-white',
    dropdownBadgeIdle:
      'bg-rose-100/65 text-rose-800/75 group-hover/zone:bg-rose-200 group-hover/zone:text-rose-950 dark:bg-rose-900/40 dark:text-rose-300/80 dark:group-hover/zone:bg-rose-800 dark:group-hover/zone:text-white',
    dropdownBadgeActive:
      'bg-rose-600 text-white dark:bg-rose-500 dark:text-slate-950',
    chipIdle:
      'border-rose-200/70 bg-rose-50/40 text-slate-700 hover:border-rose-400 hover:bg-rose-100 hover:text-slate-950 hover:shadow-2xs dark:border-rose-900/50 dark:bg-rose-950/20 dark:text-slate-300 dark:hover:border-rose-500 dark:hover:bg-rose-900/60 dark:hover:text-white',
    chipActive:
      'border-rose-700 bg-rose-700 text-white shadow-2xs dark:border-rose-400 dark:bg-rose-500 dark:text-slate-950',
    chipBadgeIdle:
      'text-rose-700/70 dark:text-rose-300/70',
    chipBadgeActive:
      'text-white/90 dark:text-slate-950/85',
  },
};

export function getZoneToneStyleSet(
  areaOrZoneName: string,
  groupId?: string,
): ZoneToneStyleSet {
  const tone = resolveZoneColorTone(areaOrZoneName, groupId);
  return ZONE_TONE_STYLES[tone];
}

export interface ZoneGroupVisualStyle {
  bgHex: string;
  softTintHex: string;
  accentHex: string;
  textHex: string;
  argbBg: string;
  argbSoftTint: string;
  argbAccent: string;
  argbText: string;
}

const ZONE_GROUP_VISUAL_STYLES: Record<string, ZoneGroupVisualStyle> = {
  prod_cutting: {
    bgHex: '#E0F2FE',
    softTintHex: '#F0F9FF',
    accentHex: '#0369A1',
    textHex: '#0C4A6E',
    argbBg: 'FFE0F2FE',
    argbSoftTint: 'FFF0F9FF',
    argbAccent: 'FF0369A1',
    argbText: 'FF0C4A6E',
  },
  warehouse: {
    bgHex: '#DCFCE7',
    softTintHex: '#F0FDF4',
    accentHex: '#15803D',
    textHex: '#14532D',
    argbBg: 'FFDCFCE7',
    argbSoftTint: 'FFF0FDF4',
    argbAccent: 'FF15803D',
    argbText: 'FF14532D',
  },
  tech_safety: {
    bgHex: '#FEF3C7',
    softTintHex: '#FFFBEB',
    accentHex: '#B45309',
    textHex: '#78350F',
    argbBg: 'FFFEF3C7',
    argbSoftTint: 'FFFFFBEB',
    argbAccent: 'FFB45309',
    argbText: 'FF78350F',
  },
  admin_welfare: {
    bgHex: '#EDE9FE',
    softTintHex: '#F5F3FF',
    accentHex: '#6D28D9',
    textHex: '#4C1D95',
    argbBg: 'FFEDE9FE',
    argbSoftTint: 'FFF5F3FF',
    argbAccent: 'FF6D28D9',
    argbText: 'FF4C1D95',
  },
  perimeter: {
    bgHex: '#FFE4E6',
    softTintHex: '#FFF1F2',
    accentHex: '#BE123C',
    textHex: '#881337',
    argbBg: 'FFFFE4E6',
    argbSoftTint: 'FFFFF1F2',
    argbAccent: 'FFBE123C',
    argbText: 'FF881337',
  },
  unassigned: {
    bgHex: '#F1F5F9',
    softTintHex: '#F8FAFC',
    accentHex: '#475569',
    textHex: '#1E293B',
    argbBg: 'FFF1F5F9',
    argbSoftTint: 'FFF8FAFC',
    argbAccent: 'FF475569',
    argbText: 'FF1E293B',
  },
};

export function getZoneGroupVisualStyle(groupId: string): ZoneGroupVisualStyle {
  return ZONE_GROUP_VISUAL_STYLES[groupId] ?? ZONE_GROUP_VISUAL_STYLES.unassigned;
}

