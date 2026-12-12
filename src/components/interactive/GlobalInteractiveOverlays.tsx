'use client';

import React from 'react';
import { QuickPostModal } from '@/components/interactive/QuickPostModal';
import { BundleDetailDrawer } from '@/components/interactive/BundleDetailDrawer';
import { ItemDetailDrawer } from '@/components/interactive/ItemDetailDrawer';
import { SavedItemsDrawer } from '@/components/interactive/SavedItemsDrawer';
import { QuickLoginModal } from '@/components/interactive/QuickLoginModal';
import { SafetyRulesModal } from '@/components/interactive/SafetyRulesModal';
import { QuickMessagesDrawer } from '@/components/interactive/QuickMessagesDrawer';

export function GlobalInteractiveOverlays(): React.JSX.Element {
  return (
    <>
      <QuickPostModal />
      <BundleDetailDrawer />
      <ItemDetailDrawer />
      <SavedItemsDrawer />
      <QuickLoginModal />
      <SafetyRulesModal />
      <QuickMessagesDrawer />
    </>
  );
}
