export interface CategoryVisualSpec {
  shortName: string;
  iconBg: string;
  iconText: string;
  ringActive: string;
}

export interface CategoryDefinition {
  slug: string;
  /** Nhãn chuẩn SSOT (<= 22 ký tự), dùng đồng nhất ở Storefront, Sidebar Tìm kiếm & Form Đăng tin */
  name: string;
  iconName: string;
  isAcademic: boolean;
  requiresAdult18Plus: boolean;
  sortOrder: number;
  /** Hiển thị trên thanh danh mục ngang ở Storefront (9 danh mục cốt lõi) */
  showInStorefrontNav: boolean;
  visual: CategoryVisualSpec;
}

/**
 * Single Source of Truth (SSOT) cho cây danh mục CamPass Hà Nội.
 * 10 danh mục (gồm 8 danh mục phổ thông + 2 danh mục 18+ theo Điều 21 BLDS 2015),
 * toàn bộ nhãn <= 22 ký tự để không bao giờ bị cắt cụt trên Sidebar Tìm kiếm
 * và hiển thị cân đối dạng lưới 2 cột (5x2 cho 18+, 4x2 cho 16–17) trên Form Đăng tin.
 */
export const CAMPASS_CATEGORIES = [
  {
    slug: 'giao-trinh-dai-hoc',
    name: 'Giáo trình ĐH',
    iconName: 'BookOpen',
    isAcademic: true,
    requiresAdult18Plus: false,
    sortOrder: 1,
    showInStorefrontNav: true,
    visual: {
      shortName: 'Giáo trình ĐH',
      iconBg: 'bg-emerald-50',
      iconText: 'text-emerald-700',
      ringActive: 'ring-emerald-500/30 border-emerald-500 bg-emerald-50/70',
    },
  },
  {
    slug: 'on-thi-thpt-ielts-hsa-tsa',
    name: 'Ôn thi & IELTS',
    iconName: 'GraduationCap',
    isAcademic: true,
    requiresAdult18Plus: false,
    sortOrder: 2,
    showInStorefrontNav: true,
    visual: {
      shortName: 'Ôn thi & IELTS',
      iconBg: 'bg-indigo-50',
      iconText: 'text-indigo-700',
      ringActive: 'ring-indigo-500/30 border-indigo-500 bg-indigo-50/70',
    },
  },
  {
    slug: 'dung-cu-hoc-tap-casio',
    name: 'Dụng cụ & Casio',
    iconName: 'Calculator',
    isAcademic: true,
    requiresAdult18Plus: false,
    sortOrder: 3,
    showInStorefrontNav: true,
    visual: {
      shortName: 'Dụng cụ & Casio',
      iconBg: 'bg-sky-50',
      iconText: 'text-sky-700',
      ringActive: 'ring-sky-500/30 border-sky-500 bg-sky-50/70',
    },
  },
  {
    slug: 'noi-that-phong-tro',
    name: 'Bàn ghế & Nội thất',
    iconName: 'LampDesk',
    isAcademic: false,
    requiresAdult18Plus: false,
    sortOrder: 4,
    showInStorefrontNav: true,
    visual: {
      shortName: 'Bàn ghế & Nội thất',
      iconBg: 'bg-amber-50',
      iconText: 'text-amber-700',
      ringActive: 'ring-amber-500/30 border-amber-500 bg-amber-50/70',
    },
  },
  {
    slug: 'dien-gia-dung-sinh-vien',
    name: 'Đồ điện phòng trọ',
    iconName: 'Fan',
    isAcademic: false,
    requiresAdult18Plus: false,
    sortOrder: 5,
    showInStorefrontNav: true,
    visual: {
      shortName: 'Đồ điện phòng trọ',
      iconBg: 'bg-orange-50',
      iconText: 'text-orange-700',
      ringActive: 'ring-orange-500/30 border-orange-500 bg-orange-50/70',
    },
  },
  {
    slug: 'phu-kien-cong-nghe',
    name: 'Phụ kiện công nghệ',
    iconName: 'Headphones',
    isAcademic: false,
    requiresAdult18Plus: false,
    sortOrder: 6,
    showInStorefrontNav: true,
    visual: {
      shortName: 'Phụ kiện công nghệ',
      iconBg: 'bg-violet-50',
      iconText: 'text-violet-700',
      ringActive: 'ring-violet-500/30 border-violet-500 bg-violet-50/70',
    },
  },
  {
    slug: 'thiet-bi-gia-tri-cao-18-plus',
    name: 'Laptop & Máy ảnh',
    iconName: 'Laptop',
    isAcademic: false,
    requiresAdult18Plus: true,
    sortOrder: 7,
    showInStorefrontNav: true,
    visual: {
      shortName: 'Laptop & Máy ảnh',
      iconBg: 'bg-blue-50',
      iconText: 'text-blue-700',
      ringActive: 'ring-blue-500/30 border-blue-500 bg-blue-50/70',
    },
  },
  {
    slug: 'xe-dap-di-hoc',
    name: 'Xe đạp & Di chuyển',
    iconName: 'Bike',
    isAcademic: false,
    requiresAdult18Plus: false,
    sortOrder: 8,
    showInStorefrontNav: true,
    visual: {
      shortName: 'Xe đạp & Di chuyển',
      iconBg: 'bg-teal-50',
      iconText: 'text-teal-700',
      ringActive: 'ring-teal-500/30 border-teal-500 bg-teal-50/70',
    },
  },
  {
    slug: 'thoi-trang-dong-phuc',
    name: 'Thời trang & KTX',
    iconName: 'Backpack',
    isAcademic: false,
    requiresAdult18Plus: false,
    sortOrder: 9,
    showInStorefrontNav: true,
    visual: {
      shortName: 'Thời trang & KTX',
      iconBg: 'bg-pink-50',
      iconText: 'text-pink-700',
      ringActive: 'ring-pink-500/30 border-pink-500 bg-pink-50/70',
    },
  },
  {
    slug: 'phuong-tien-dang-ky-18-plus',
    name: 'Xe máy > 50cc (18+)',
    iconName: 'ShieldAlert',
    isAcademic: false,
    requiresAdult18Plus: true,
    sortOrder: 10,
    showInStorefrontNav: false,
    visual: {
      shortName: 'Xe máy > 50cc (18+)',
      iconBg: 'bg-slate-100',
      iconText: 'text-slate-700',
      ringActive: 'ring-slate-500/30 border-slate-500 bg-slate-100',
    },
  },
] as const satisfies readonly CategoryDefinition[];

export type ValidCategorySlug = (typeof CAMPASS_CATEGORIES)[number]['slug'];

export const VALID_CATEGORY_SLUGS: readonly [
  ValidCategorySlug,
  ...ValidCategorySlug[],
] = [
  CAMPASS_CATEGORIES[0].slug,
  ...CAMPASS_CATEGORIES.slice(1).map((cat) => cat.slug),
];

export const CATEGORY_BY_SLUG: Readonly<Record<string, CategoryDefinition>> =
  Object.fromEntries(CAMPASS_CATEGORIES.map((cat) => [cat.slug, cat]));

export const CATEGORY_VISUALS: Record<string, CategoryVisualSpec> =
  Object.fromEntries(CAMPASS_CATEGORIES.map((cat) => [cat.slug, cat.visual]));

export const STOREFRONT_SUBNAV_CATEGORIES: readonly CategoryDefinition[] =
  CAMPASS_CATEGORIES.filter((cat) => cat.showInStorefrontNav);

export function getCategoryLabel(slug: string, fallbackName?: string): string {
  return CATEGORY_BY_SLUG[slug]?.name ?? fallbackName ?? slug;
}

export function getCategoryVisual(
  slug: string,
  fallbackName: string
): CategoryVisualSpec {
  return (
    CATEGORY_VISUALS[slug] ?? {
      shortName: fallbackName,
      iconBg: 'bg-slate-100',
      iconText: 'text-slate-700',
      ringActive: 'ring-emerald-500/30 border-emerald-500 bg-emerald-50/70',
    }
  );
}
