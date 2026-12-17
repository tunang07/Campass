import type { AgeTier } from '@/lib/age-guard';
import type { AcademicTerm, ListingImageItem, ListingLane } from '@/db/schema';
import type { EditableListingDto } from '@/modules/catalog';

export interface SellListingFormProps {
  mode?: 'create' | 'edit';
  initialListing?: EditableListingDto;
  sellerAgeTier: AgeTier;
  sellerIsEduVerified?: boolean;
  defaultDistrict: HanoiDistrict;
  defaultLandmarkId: number | null;
  categories: Array<{
    id: number;
    slug: string;
    name: string;
    iconName: string;
    isAcademic: boolean;
    requiresAdult18Plus: boolean;
  }>;
  landmarks: Array<{
    id: number;
    name: string;
    shortName: string;
    district: HanoiDistrict;
    landmarkType: string;
    isMinorSafeSpot: boolean;
  }>;
  bundles?: Array<{ id: string; title: string }>;
}

export type { ListingLane };

export function isLongAllCapsTitle(title: string): boolean {
  const trimmed = title.trim();
  if (trimmed.length <= 20) return false;
  const lettersOnly = trimmed.replace(/[^A-Za-zÀ-ỹ]/g, '');
  return (
    lettersOnly.length > 10 &&
    lettersOnly === lettersOnly.toUpperCase() &&
    lettersOnly !== lettersOnly.toLowerCase()
  );
}
import {
  normalizeCourseCode,
  type HanoiUniversityCode,
} from '@/lib/constants/academics';
import { getCategoryLabel } from '@/lib/constants/categories';
import {
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import type { ListingCardDto } from '@/modules/search';
import type { SellConditionValue } from '@/components/listings/sell/SellPricingAndOfferSection';
import type { SellExamTag } from '@/components/listings/sell/SellAcademicSection';

export function buildSellPreviewListingDto(params: {
  bundleId: string;
  title: string;
  description: string;
  priceVnd: string;
  originalPriceVnd: string;
  isGiveaway: boolean;
  condition: SellConditionValue;
  hanoiDistrict: HanoiDistrict;
  courseCode: string;
  universityCode: '' | HanoiUniversityCode;
  academicTerm: '' | AcademicTerm;
  examTag: SellExamTag;
  meetupNote: string;
  images: ListingImageItem[];
  selectedCategory?: {
    slug: string;
    name: string;
    requiresAdult18Plus: boolean;
  };
  selectedLandmark?: {
    id: number;
    name: string;
    shortName: string;
    isMinorSafeSpot: boolean;
  };
  sellerIsEduVerified: boolean;
}): ListingCardDto {
  const previewPrice = params.isGiveaway
    ? 0
    : Math.max(0, Number(params.priceVnd || '0'));

  return {
    id: 'preview-listing',
    slug: 'preview',
    sellerId: 'preview-seller',
    bundleId: params.bundleId || null,
    title: params.title,
    description: params.description,
    priceVnd: previewPrice,
    originalPriceVnd: params.originalPriceVnd
      ? Number(params.originalPriceVnd)
      : null,
    isGiveaway: params.isGiveaway || previewPrice === 0,
    isNegotiable: !params.isGiveaway,
    condition: params.condition,
    status: 'ACTIVE',
    hanoiDistrict: params.hanoiDistrict,
    academicMeta:
      params.courseCode ||
      params.universityCode ||
      params.academicTerm ||
      params.examTag
        ? {
            courseCode: normalizeCourseCode(params.courseCode) ?? undefined,
            universityCode: params.universityCode || undefined,
            universityShortName: params.universityCode || undefined,
            academicTerm: params.academicTerm || undefined,
            examTag: params.examTag || undefined,
          }
        : null,
    meetupNote: params.meetupNote || null,
    images: params.images,
    isBoosted: false,
    boostedUntil: null,
    createdAt: new Date(),
    postedRelativeLabel: 'Vừa đăng',
    categoryName: params.selectedCategory
      ? getCategoryLabel(
          params.selectedCategory.slug,
          params.selectedCategory.name
        )
      : 'Chưa chọn danh mục',
    categorySlug: params.selectedCategory?.slug ?? 'other',
    requiresAdult18Plus: params.selectedCategory?.requiresAdult18Plus ?? false,
    landmarkId: params.selectedLandmark?.id ?? 0,
    landmarkName:
      params.selectedLandmark?.name ??
      HANOI_DISTRICT_LABELS[params.hanoiDistrict],
    landmarkShortName:
      params.selectedLandmark?.shortName ??
      HANOI_DISTRICT_LABELS[params.hanoiDistrict],
    landmarkSafeHint: '',
    landmarkIsMinorSafe: params.selectedLandmark?.isMinorSafeSpot ?? true,
    sellerUsername: 'ban',
    sellerFullName: 'Bạn',
    sellerIsEduVerified: params.sellerIsEduVerified,
    sellerTrustScore: 100,
  };
}
