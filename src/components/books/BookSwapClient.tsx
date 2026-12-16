'use client';

import React, { useEffect, useMemo, useState, useTransition } from 'react';
import { useQueryStates } from 'nuqs';
import { AnimatePresence, motion } from 'motion/react';
import {
  normalizeCourseCodeList,
  resolveCourseInputToCode,
  type FeaturedBookSeniorCardData,
  type HanoiUniversityCode,
  type UniversityCoursePackSuggestion,
} from '@/lib/constants/academics';
import type { BookSwapMatchesResult } from '@/modules/books';
import { BookSwapCoursePackSection } from '@/components/books/BookSwapCoursePackSection';
import { BookSwapDirectMatches } from '@/components/books/BookSwapDirectMatches';
import { BookSwapSelectorBar } from '@/components/books/BookSwapSelectorBar';
import {
  bookSwapParsers,
  buildRealFeaturedSeniorsForUniversity,
  buildSuggestedCoursePacksForUniversity,
  type QuickPreset,
} from '@/components/books/book-swap-helpers';

export function BookSwapClient({
  initialUniversityCode,
  initialNeededCodes,
  initialOfferingCodes,
  initialResult,
  realFeaturedSeniors = [],
}: {
  initialUniversityCode: HanoiUniversityCode;
  initialNeededCodes: string[];
  initialOfferingCodes: string[];
  initialResult: BookSwapMatchesResult | null;
  realFeaturedSeniors?: FeaturedBookSeniorCardData[];
}): React.JSX.Element {
  const [, setQueryParams] = useQueryStates(bookSwapParsers, {
    shallow: false,
    history: 'push',
  });
  const [isPending, startTransition] = useTransition();

  const [universityCode, setUniversityCode] = useState<HanoiUniversityCode>(
    initialUniversityCode
  );
  const [neededCodes, setNeededCodes] = useState<string[]>(initialNeededCodes);
  const [neededDraft, setNeededDraft] = useState('');
  const [offeringCodes, setOfferingCodes] =
    useState<string[]>(initialOfferingCodes);
  const [offeringDraft, setOfferingDraft] = useState('');
  const [showOfferingBox, setShowOfferingBox] = useState(
    initialOfferingCodes.length > 0
  );

  const initialNeededKey = initialNeededCodes.join(',');
  const initialOfferingKey = initialOfferingCodes.join(',');

  useEffect(() => {
    setUniversityCode(initialUniversityCode);
    setNeededCodes(initialNeededKey ? initialNeededKey.split(',') : []);
    setOfferingCodes(initialOfferingKey ? initialOfferingKey.split(',') : []);
    if (initialOfferingKey) {
      setShowOfferingBox(true);
    }
  }, [initialUniversityCode, initialNeededKey, initialOfferingKey]);

  const navigateWithParams = (
    uni: HanoiUniversityCode,
    need: string[],
    offer: string[]
  ) => {
    startTransition(() => {
      void setQueryParams({
        uni,
        need: need.length > 0 ? need.join(',') : '',
        offer: offer.length > 0 ? offer.join(',') : '',
      });
    });
  };

  const resetToDiscovery = () => {
    setNeededCodes([]);
    setNeededDraft('');
    setOfferingCodes([]);
    setOfferingDraft('');
    startTransition(() => {
      void setQueryParams({ uni: universityCode, need: '', offer: '' });
    });
  };

  const resolveDraftList = (
    existing: string[],
    draft: string,
    uni: HanoiUniversityCode
  ): string[] => {
    const trimmed = draft.trim();
    if (!trimmed) return existing;
    const tokens = trimmed
      .split(/[,;\n]+/)
      .map((t) => resolveCourseInputToCode(t, uni))
      .filter((t): t is string => Boolean(t));
    return normalizeCourseCodeList([...existing, ...tokens], 10);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finalNeed = resolveDraftList(
      neededCodes,
      neededDraft,
      universityCode
    );
    const finalOffer = resolveDraftList(
      offeringCodes,
      offeringDraft,
      universityCode
    );
    setNeededCodes(finalNeed);
    setNeededDraft('');
    setOfferingCodes(finalOffer);
    setOfferingDraft('');
    if (finalNeed.length === 0) return;
    navigateWithParams(universityCode, finalNeed, finalOffer);
  };

  const applyPreset = (preset: QuickPreset) => {
    setUniversityCode(preset.universityCode);
    setNeededCodes(preset.courses);
    setNeededDraft('');
    navigateWithParams(preset.universityCode, preset.courses, offeringCodes);
  };

  const addSingleCourseFromCard = (
    code: string,
    cardUni: HanoiUniversityCode
  ) => {
    const targetUni = universityCode === 'OTHER' ? cardUni : universityCode;
    if (targetUni !== universityCode) {
      setUniversityCode(targetUni);
    }
    setNeededCodes(normalizeCourseCodeList([...neededCodes, code], 10));
  };

  const filterImmediatelyByCourseCode = (
    code: string,
    cardUni: HanoiUniversityCode
  ) => {
    const targetUni = universityCode === 'OTHER' ? cardUni : universityCode;
    const merged = normalizeCourseCodeList([...neededCodes, code], 10);
    setUniversityCode(targetUni);
    setNeededCodes(merged);
    setNeededDraft('');
    navigateWithParams(targetUni, merged, offeringCodes);
  };

  const applyCoursePack = (pack: UniversityCoursePackSuggestion) => {
    const packCodes = [...pack.courseCodes];
    setUniversityCode(pack.universityCode);
    setNeededCodes(packCodes);
    setNeededDraft('');
    navigateWithParams(pack.universityCode, packCodes, offeringCodes);
  };

  const featuredSeniors = useMemo(
    () =>
      buildRealFeaturedSeniorsForUniversity(
        universityCode,
        realFeaturedSeniors
      ),
    [universityCode, realFeaturedSeniors]
  );

  const suggestedCoursePacks = useMemo(
    () => buildSuggestedCoursePacksForUniversity(universityCode),
    [universityCode]
  );

  const canSubmit =
    neededCodes.length > 0 ||
    Boolean(resolveCourseInputToCode(neededDraft, universityCode));

  const activeSectionKey = initialResult
    ? `results-${initialResult.universityCode ?? 'none'}-${initialResult.neededCourseCodes.join('-')}`
    : `discovery-${universityCode}`;

  return (
    <div className="space-y-6">
      <BookSwapSelectorBar
        universityCode={universityCode}
        neededCodes={neededCodes}
        neededDraft={neededDraft}
        offeringCodes={offeringCodes}
        offeringDraft={offeringDraft}
        showOfferingBox={showOfferingBox}
        canSubmit={canSubmit}
        isPending={isPending}
        onUniversityChange={setUniversityCode}
        onNeededCodesChange={setNeededCodes}
        onNeededDraftChange={setNeededDraft}
        onOfferingCodesChange={setOfferingCodes}
        onOfferingDraftChange={setOfferingDraft}
        onShowOfferingBox={() => setShowOfferingBox(true)}
        onApplyPreset={applyPreset}
        onSubmit={handleSubmit}
      />

      <AnimatePresence mode="wait">
        <motion.div
          key={activeSectionKey}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: isPending ? 0.65 : 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
        >
          {initialResult ? (
            <BookSwapDirectMatches
              result={initialResult}
              universityCode={universityCode}
              onResetToDiscovery={resetToDiscovery}
            />
          ) : (
            <BookSwapCoursePackSection
              universityCode={universityCode}
              neededCodes={neededCodes}
              featuredSeniors={featuredSeniors}
              suggestedCoursePacks={suggestedCoursePacks}
              onAddCourseFromSenior={addSingleCourseFromCard}
              onFilterByCourseCode={filterImmediatelyByCourseCode}
              onApplyCoursePack={applyCoursePack}
            />
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
