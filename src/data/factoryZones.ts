import { ReportSection } from '../types/report';

export interface FactoryZoneOption {
  name: string;
  mapCode: string;
  groupId: string;
  subtitle?: string;
  aliases: string[];
}

export interface FactoryZoneGroup {
  id: string;
  label: string;
  zones: FactoryZoneOption[];
}

export const DT1_EVAC_MAP_IMAGE_URL =
  '/assets/aistudio/TI-so-do-tong-the-bang-cong-3000x1500mm-12000px_b60c0d80.png';

export const DT1_ZONE_GROUPS: FactoryZoneGroup[] = [
  {
    id: 't1_sx',
    label: 'Tầng 1 · Sản xuất',
    zones: [
      {
        name: 'Xưởng Sản Xuất 1',
        mapCode: '#1',
        groupId: 't1_sx',
        subtitle: 'Xưởng 1 · Xưởng may',
        aliases: [
          'xưởng sản xuất 1',
          'xưởng 1',
          'xuong 1',
          'x1',
          'nhà xưởng 1',
          'xưởng may',
          'xuong may',
          'xưởng sx',
          'xuong sx',
          'sản xuất 1',
          'sx1',
          'production area 1',
        ],
      },
      {
        name: 'Cắt Phối Hàng',
        mapCode: '#2',
        groupId: 't1_sx',
        subtitle: 'Hay gọi: Xưởng 3',
        aliases: [
          'cắt phối hàng',
          'cat phoi hang',
          'xưởng 3',
          'xuong 3',
          'x3',
          'x.3',
          'nhà xưởng 3',
          'nha xuong 3',
          'tổ cắt',
          'to cat',
          'nhà cắt',
          'khu cắt',
          'khu vực cắt',
          'khu vực cắt rặp',
          'khu vực cắt rập',
          'cắt rặp',
          'cắt rập',
          'phối hàng',
          'phoi hang',
          'cutting & bundling',
        ],
      },
      {
        name: 'Tổ Thay Thân',
        mapCode: '#3',
        groupId: 't1_sx',
        subtitle: 'Thay thân / Tẩy hàng',
        aliases: [
          'tổ thay thân',
          'to thay than',
          'thay thân',
          'p.thay thân',
          'p. thay thân',
          'phòng thay thân',
          'kv thay thân',
          'khu vực thay thân',
          'khu vực thay thân/tẩy hàng',
          'thay thân/tẩy hàng',
          'khu giặt tẩy',
          'khu giat tay',
          'giặt tẩy',
          'p. tẩy hàng',
          'p.tẩy hàng',
          'phòng tẩy hàng',
          'khu tẩy hàng',
          'tẩy hàng',
          'panel replacement',
        ],
      },
      {
        name: 'Tổ Lập Trình - Kho Máy',
        mapCode: '#5',
        groupId: 't1_sx',
        aliases: [
          'tổ lập trình - kho máy',
          'tổ lập trình',
          'to lap trinh',
          'lập trình',
          'kho máy',
          'khu lập trình',
          'programming & machinery',
        ],
      },
      {
        name: 'Đóng Gói 2',
        mapCode: '#6',
        groupId: 't1_sx',
        aliases: [
          'đóng gói 2',
          'dong goi 2',
          'đóng gói',
          'dong goi',
          'khu đóng gói',
          'ủi, đóng gói, qc',
          'packing 2',
        ],
      },
    ],
  },
  {
    id: 't1_kho_hc',
    label: 'Tầng 1 · Kho & Văn phòng',
    zones: [
      {
        name: 'Kho Thành Phẩm',
        mapCode: '#7',
        groupId: 't1_kho_hc',
        aliases: [
          'kho thành phẩm',
          'kho thanh pham',
          'kho tp',
          'thành phẩm',
          'finished goods',
        ],
      },
      {
        name: 'Kho Vải',
        mapCode: '#8',
        groupId: 't1_kho_hc',
        aliases: ['kho vải', 'kho vai', 'fabric warehouse'],
      },
      {
        name: 'Kho Chỉ & Phụ Liệu',
        mapCode: '#9',
        groupId: 't1_kho_hc',
        aliases: [
          'kho chỉ & phụ liệu',
          'kho chỉ, phụ liệu',
          'kho chỉ và phụ liệu',
          'kho chỉ',
          'kho chi',
          'kho phụ liệu',
          'phụ liệu',
          'thread & accessories',
        ],
      },
      {
        name: 'Đại Sảnh · Lễ Tân',
        mapCode: '#11',
        groupId: 't1_kho_hc',
        aliases: [
          'đại sảnh · lễ tân',
          'đại sảnh',
          'lễ tân',
          'sảnh chính',
          'tiếp tân',
          'reception',
        ],
      },
      {
        name: 'Phòng Y Tế',
        mapCode: '+',
        groupId: 't1_kho_hc',
        aliases: [
          'phòng y tế',
          'y tế',
          'trạm y tế',
          'tủ y tế',
          'medical room',
        ],
      },
      {
        name: 'Khu Vực Xuất Hàng',
        mapCode: 'Xuất',
        groupId: 't1_kho_hc',
        aliases: [
          'khu vực xuất hàng',
          'xuất hàng',
          'cửa xuất hàng',
          'cổng xuất hàng',
          'bãi xuất hàng',
          'shipping area',
        ],
      },
    ],
  },
  {
    id: 't1_phutro',
    label: 'Tầng 1 · Phụ trợ & Ngoài trời',
    zones: [
      {
        name: 'WC',
        mapCode: 'WC',
        groupId: 't1_phutro',
        subtitle: 'Nhà vệ sinh',
        aliases: [
          'wc',
          'nhà vệ sinh',
          'nvs',
          'toilet',
          'nhà vệ sinh nữ',
          'nhà vệ sinh (nữ)',
          'nvs nữ',
          'wc nữ',
          'toilet nữ',
          'nhà vệ sinh nam',
          'nhà vệ sinh (nam)',
          'nvs nam',
          'wc nam',
          'toilet nam',
          'toilet, vòi rửa tay',
          'toilets',
        ],
      },
      {
        name: 'Nhà Xe',
        mapCode: 'P',
        groupId: 't1_phutro',
        subtitle: 'Bãi xe Tầng 1',
        aliases: [
          'nhà xe',
          'nha xe',
          'bãi xe',
          'nhà xe tầng 1',
          'parking area',
        ],
      },
      {
        name: 'Kho Rác Công Nghiệp / Nguy Hại',
        mapCode: 'Rác',
        groupId: 't1_phutro',
        aliases: [
          'kho rác công nghiệp / nguy hại',
          'kho rác nguy hại',
          'kho rác công nghiệp',
          'kho rác',
          'rác nguy hại',
          'nhà rác',
          'industrial / hazardous waste',
        ],
      },
      {
        name: 'Trạm Điện',
        mapCode: 'Điện',
        groupId: 't1_phutro',
        aliases: ['trạm điện', 'tram dien', 'phòng điện', 'trạm biến áp', 'electrical substation'],
      },
      {
        name: 'X. Lý Nước',
        mapCode: 'Nước',
        groupId: 't1_phutro',
        subtitle: 'Xử lý nước thải',
        aliases: [
          'x. lý nước',
          'x lý nước',
          'xử lý nước',
          'xử lý nước thải',
          'trạm xử lý nước',
          'xl nước',
          'wastewater treatment',
        ],
      },
      {
        name: 'Trạm PCCC',
        mapCode: 'PCCC',
        groupId: 't1_phutro',
        subtitle: 'Bơm & Máy phát',
        aliases: [
          'trạm pccc',
          'tram pccc',
          'trạm bơm pccc',
          'nhà bơm pccc',
          'fire safety station',
        ],
      },
      {
        name: 'Phòng Bảo Vệ',
        mapCode: 'BV',
        groupId: 't1_phutro',
        subtitle: 'Cổng chính',
        aliases: [
          'phòng bảo vệ',
          'bảo vệ',
          'cổng',
          'cổng chính',
          'cổng đi chính',
          'guard post',
        ],
      },
      {
        name: 'Máy Phát Điện · Kho Nhiên Liệu',
        mapCode: 'MPĐ',
        groupId: 't1_phutro',
        aliases: [
          'máy phát điện · kho nhiên liệu',
          'máy phát điện',
          'kho nhiên liệu',
          'kho dầu',
          'generator & fuel store',
        ],
      },
    ],
  },
  {
    id: 't2',
    label: 'Tầng 2',
    zones: [
      {
        name: 'Căn Tin & May Mẫu',
        mapCode: '#21',
        groupId: 't2',
        aliases: [
          'căn tin & may mẫu',
          'căn tin',
          'căng tin',
          'canteen',
          'nhà ăn',
          'bếp ăn',
          'may mẫu',
          'phòng may mẫu',
          'canteen & sample room',
        ],
      },
      {
        name: 'Xưởng 2 · Tầng 2',
        mapCode: '#22',
        groupId: 't2',
        aliases: [
          'xưởng 2 · tầng 2',
          'xưởng 2',
          'xuong 2',
          'x2',
          'nhà xưởng 2',
          'tầng 2 xưởng 2',
          'sản xuất 2',
          'production 2',
        ],
      },
      {
        name: 'Nhà Xe · Tầng 2',
        mapCode: '#23',
        groupId: 't2',
        aliases: [
          'nhà xe · tầng 2',
          'nhà xe tầng 2',
          'nha xe tang 2',
          'bãi xe tầng 2',
          'parking 2f',
        ],
      },
      {
        name: 'Văn Phòng Tầng 2',
        mapCode: '#24',
        groupId: 't2',
        subtitle: 'Nhìn xuống Xưởng 1',
        aliases: [
          'văn phòng tầng 2',
          'van phong tang 2',
          'văn phòng',
          'vp tầng 2',
          'vp2',
          'office 2f',
        ],
      },
    ],
  },
];

export const DT1_ZONES: FactoryZoneOption[] = DT1_ZONE_GROUPS.flatMap((g) => g.zones);

export function isTightenedFactoryZones(factoryId?: string): boolean {
  return factoryId === 'TI';
}

export function stripVietnameseDiacritics(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .trim()
    .toLowerCase();
}

interface IndexedDt1Zone {
  zone: FactoryZoneOption;
  nameLower: string;
  nameStripped: string;
  codeLower: string;
  subLower: string;
  subStripped: string;
  aliases: { raw: string; lower: string; stripped: string }[];
}

const INDEXED_DT1_ZONES: IndexedDt1Zone[] = DT1_ZONES.map((zone) => ({
  zone,
  nameLower: zone.name.toLowerCase(),
  nameStripped: stripVietnameseDiacritics(zone.name),
  codeLower: zone.mapCode.toLowerCase(),
  subLower: (zone.subtitle ?? '').toLowerCase(),
  subStripped: stripVietnameseDiacritics(zone.subtitle ?? ''),
  aliases: zone.aliases.map((al) => ({
    raw: al,
    lower: al.toLowerCase(),
    stripped: stripVietnameseDiacritics(al),
  })),
}));

const DT1_EXACT_MATCH_MAP = new Map<
  string,
  { zone: FactoryZoneOption; matchedAlias?: string }
>();

// 1. Register canonical names first so they always win over aliases
for (const entry of INDEXED_DT1_ZONES) {
  if (!DT1_EXACT_MATCH_MAP.has(entry.nameLower)) {
    DT1_EXACT_MATCH_MAP.set(entry.nameLower, { zone: entry.zone });
  }
  if (!DT1_EXACT_MATCH_MAP.has(entry.nameStripped)) {
    DT1_EXACT_MATCH_MAP.set(entry.nameStripped, { zone: entry.zone });
  }
}

// 2. Register aliases
for (const entry of INDEXED_DT1_ZONES) {
  for (const al of entry.aliases) {
    if (!DT1_EXACT_MATCH_MAP.has(al.lower)) {
      DT1_EXACT_MATCH_MAP.set(al.lower, { zone: entry.zone, matchedAlias: al.raw });
    }
    if (!DT1_EXACT_MATCH_MAP.has(al.stripped)) {
      DT1_EXACT_MATCH_MAP.set(al.stripped, { zone: entry.zone, matchedAlias: al.raw });
    }
  }
}

const ALL_DT1_SEARCH_DEFAULT: { zone: FactoryZoneOption; matchedAlias?: string }[] =
  DT1_ZONES.map((zone) => ({ zone }));

export function getFactoryZoneGroups(factoryId?: string): FactoryZoneGroup[] {
  if (factoryId === 'TI') {
    return DT1_ZONE_GROUPS;
  }
  return [];
}

export function getFactoryZoneNames(factoryId?: string): string[] {
  if (factoryId === 'TI') {
    return DT1_ZONES.map((z) => z.name);
  }
  return [];
}

export function resolveFactoryZoneMatch(
  rawArea: string,
  factoryId?: string,
): { zone: FactoryZoneOption; matchedAlias?: string } | null {
  if (factoryId !== 'TI') return null;
  const trimmed = rawArea.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  const directHit = DT1_EXACT_MATCH_MAP.get(lower);
  if (directHit) return directHit;

  const stripped = stripVietnameseDiacritics(trimmed);
  return DT1_EXACT_MATCH_MAP.get(stripped) ?? null;
}

export function searchFactoryZones(
  query: string,
  factoryId?: string,
): { zone: FactoryZoneOption; matchedAlias?: string }[] {
  if (factoryId !== 'TI') return [];
  const trimmed = query.trim();
  if (!trimmed) {
    return ALL_DT1_SEARCH_DEFAULT;
  }

  const lower = trimmed.toLowerCase();
  const stripped = stripVietnameseDiacritics(trimmed);
  const results: { zone: FactoryZoneOption; matchedAlias?: string; score: number }[] = [];

  for (const entry of INDEXED_DT1_ZONES) {
    if (entry.nameLower === lower || entry.nameStripped === stripped) {
      results.push({ zone: entry.zone, score: 100 });
      continue;
    }

    const exactAlias = entry.aliases.find(
      (al) => al.lower === lower || al.stripped === stripped,
    );
    if (exactAlias) {
      results.push({ zone: entry.zone, matchedAlias: exactAlias.raw, score: 95 });
      continue;
    }

    if (
      entry.nameLower.includes(lower) ||
      entry.nameStripped.includes(stripped) ||
      entry.codeLower === lower ||
      entry.codeLower === `#${lower}`
    ) {
      results.push({ zone: entry.zone, score: 80 });
      continue;
    }

    const partialAlias = entry.aliases.find(
      (al) => al.lower.includes(lower) || al.stripped.includes(stripped),
    );
    if (partialAlias) {
      results.push({ zone: entry.zone, matchedAlias: partialAlias.raw, score: 70 });
      continue;
    }

    if (
      entry.subLower &&
      (entry.subLower.includes(lower) || entry.subStripped.includes(stripped))
    ) {
      results.push({ zone: entry.zone, score: 60 });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.map(({ zone, matchedAlias }) => ({ zone, matchedAlias }));
}

export function findLegacyAreaMismatches(
  sections: ReportSection[],
  factoryId?: string,
): { count: number; examples: string[] } {
  if (factoryId !== 'TI') return { count: 0, examples: [] };
  let count = 0;
  const examples = new Set<string>();

  for (const sec of sections) {
    for (const row of sec.rows) {
      const clean = row.area.trim();
      if (!clean) continue;
      const match = resolveFactoryZoneMatch(clean, factoryId);
      if (match && match.zone.name !== clean) {
        count += 1;
        if (examples.size < 3) {
          examples.add(`${clean} → ${match.zone.name}`);
        }
      }
    }
  }

  return { count, examples: Array.from(examples) };
}

export type SemanticZoneGroupId =
  | 'prod_cutting'
  | 'warehouse'
  | 'tech_safety'
  | 'admin_welfare'
  | 'perimeter'
  | 'unassigned';

export interface ZoneGroupClassification {
  id: SemanticZoneGroupId;
  label: string;
  shortLabel: string;
  sortOrder: number;
}

const SEMANTIC_ZONE_GROUPS: Record<SemanticZoneGroupId, ZoneGroupClassification> = {
  prod_cutting: {
    id: 'prod_cutting',
    label: 'Sản xuất & Cắt may',
    shortLabel: 'Sản xuất',
    sortOrder: 1,
  },
  warehouse: {
    id: 'warehouse',
    label: 'Kho & Xuất nhập',
    shortLabel: 'Kho hàng',
    sortOrder: 2,
  },
  tech_safety: {
    id: 'tech_safety',
    label: 'Kỹ thuật, PCCC & Hạ tầng',
    shortLabel: 'Kỹ thuật / PCCC',
    sortOrder: 3,
  },
  admin_welfare: {
    id: 'admin_welfare',
    label: 'Văn phòng, Y tế & Sinh hoạt',
    shortLabel: 'VP / Sinh hoạt',
    sortOrder: 4,
  },
  perimeter: {
    id: 'perimeter',
    label: 'Cổng, Bãi xe & Ngoại vi',
    shortLabel: 'Cổng / Bãi xe',
    sortOrder: 5,
  },
  unassigned: {
    id: 'unassigned',
    label: 'Khu vực khác',
    shortLabel: 'Khác',
    sortOrder: 6,
  },
};

export const ALL_SEMANTIC_ZONE_GROUPS: ZoneGroupClassification[] = [
  SEMANTIC_ZONE_GROUPS.prod_cutting,
  SEMANTIC_ZONE_GROUPS.warehouse,
  SEMANTIC_ZONE_GROUPS.tech_safety,
  SEMANTIC_ZONE_GROUPS.admin_welfare,
  SEMANTIC_ZONE_GROUPS.perimeter,
];

export function classifyAreaZoneGroup(
  rawArea: string,
  factoryId?: string,
): ZoneGroupClassification {
  const trimmed = rawArea.trim();
  if (!trimmed) return SEMANTIC_ZONE_GROUPS.unassigned;

  if (factoryId === 'TI') {
    const dt1Match = resolveFactoryZoneMatch(trimmed, 'TI');
    if (dt1Match) {
      if (dt1Match.zone.groupId === 't1_sx') return SEMANTIC_ZONE_GROUPS.prod_cutting;
      if (dt1Match.zone.groupId === 't1_kho_hc') {
        if (/y tế|sảnh|lễ tân/i.test(dt1Match.zone.name)) {
          return SEMANTIC_ZONE_GROUPS.admin_welfare;
        }
        return SEMANTIC_ZONE_GROUPS.warehouse;
      }
      if (dt1Match.zone.groupId === 't1_phutro') {
        if (/wc/i.test(dt1Match.zone.name)) return SEMANTIC_ZONE_GROUPS.admin_welfare;
        if (/nhà xe|bảo vệ/i.test(dt1Match.zone.name)) return SEMANTIC_ZONE_GROUPS.perimeter;
        return SEMANTIC_ZONE_GROUPS.tech_safety;
      }
      if (dt1Match.zone.groupId === 't2') {
        if (/xưởng 2/i.test(dt1Match.zone.name)) return SEMANTIC_ZONE_GROUPS.prod_cutting;
        if (/nhà xe/i.test(dt1Match.zone.name)) return SEMANTIC_ZONE_GROUPS.perimeter;
        return SEMANTIC_ZONE_GROUPS.admin_welfare;
      }
    }
  }

  const norm = `${trimmed.toLowerCase()} ${stripVietnameseDiacritics(trimmed)}`;

  // 1. Technical / PCCC / Utilities (check before general "kho" so "kho rác / kho nhiên liệu" hits here)
  if (
    /pccc|tram dien|trạm điện|phong dien|phòng điện|may phat|máy phát|nhien lieu|nhiên liệu|noi hoi|nồi hơi|xu ly nuoc|x\.?\s*ly nuoc|xử lý nước|rac nguy hai|rác nguy hại|kho rac|kho rác|nha rac|nhà rác|co dien|cơ điện|bao tri|bảo trì|electrical|boiler|water treatment|waste/.test(
      norm,
    )
  ) {
    return SEMANTIC_ZONE_GROUPS.tech_safety;
  }

  // 2. Perimeter / Gate / Parking
  if (
    /nha xe|nhà xe|bai xe|bãi xe|cong chinh|cổng|bao ve|bảo vệ|parking|guard|main gate/.test(
      norm,
    )
  ) {
    return SEMANTIC_ZONE_GROUPS.perimeter;
  }

  // 3. Warehouse & Shipping
  if (
    /kho\b|xuat hang|xuất hàng|nhap hang|nhập hàng|warehouse|shipping|finished goods|fabric/.test(
      norm,
    )
  ) {
    return SEMANTIC_ZONE_GROUPS.warehouse;
  }

  // 4. Admin / Welfare / Canteen / WC / Medical
  if (
    /van phong|văn phòng|dai sanh|đại sảnh|le tan|lễ tân|y te|y tế|can tin|căn tin|cang tin|căng tin|bep an|bếp ăn|nha an|nhà ăn|kitchen|\bwc\b|ve sinh|vệ sinh|toilet|office|canteen|medical|reception/.test(
      norm,
    )
  ) {
    return SEMANTIC_ZONE_GROUPS.admin_welfare;
  }

  // 5. Production & Cutting & Finishing
  if (
    /xuong|xưởng|to cat|tổ cắt|cat phoi|cắt phối|cat\s*\/\s*xa|cắt|may|chuyen|chuyền|phoi hang|phối hàng|thay than|thay thân|lap trinh|lập trình|dong goi|đóng gói|hoan thanh|hoàn thành|\bui\b|ủi|\bqc\b|kcs|cutting|sewing|packing|production|unravel/.test(
      norm,
    )
  ) {
    return SEMANTIC_ZONE_GROUPS.prod_cutting;
  }

  return SEMANTIC_ZONE_GROUPS.unassigned;
}
