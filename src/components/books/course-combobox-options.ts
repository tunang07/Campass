import {
  normalizeCourseCode,
  searchHanoiCourses,
  type HanoiUniversityCode,
} from '@/lib/constants/academics';
import type { CourseComboboxOptionItem } from '@/components/books/CourseCodeSuggestionList';

export function buildCourseComboboxOptions(params: {
  draft: string;
  universityCode: HanoiUniversityCode;
  selectedCodes: readonly string[];
}): CourseComboboxOptionItem[] {
  const catalogMatches = searchHanoiCourses({
    query: params.draft,
    universityCode: params.universityCode,
    excludeCodes: [...params.selectedCodes],
    limit: 7,
  });

  const items: CourseComboboxOptionItem[] = catalogMatches.map((m) => ({
    kind: 'catalog',
    code: m.course.code,
    name: m.course.name,
    universityCode: m.course.universityCode,
    matchedAlias: m.matchedAlias,
    termHint: m.course.termHint,
  }));

  const trimmed = params.draft.trim();
  if (trimmed) {
    const normalizedCustom = normalizeCourseCode(trimmed);
    const alreadySelected = normalizedCustom
      ? params.selectedCodes.includes(normalizedCustom)
      : false;
    const alreadyInCatalog = normalizedCustom
      ? items.some((it) => it.code === normalizedCustom)
      : false;

    if (
      normalizedCustom &&
      !alreadySelected &&
      !alreadyInCatalog &&
      /[0-9]/.test(normalizedCustom)
    ) {
      items.push({
        kind: 'custom',
        code: normalizedCustom,
        name: `Thêm mã môn tự nhập "${normalizedCustom}"`,
      });
    } else if (
      normalizedCustom &&
      !alreadySelected &&
      !alreadyInCatalog &&
      items.length === 0
    ) {
      items.push({
        kind: 'custom',
        code: normalizedCustom,
        name: `Thêm mã môn "${normalizedCustom}"`,
      });
    }
  }

  return items;
}
