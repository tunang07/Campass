'use client';

import * as React from 'react';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { TooltipProvider } from '@/components/ui/tooltip';

export function AppProviders({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <NuqsAdapter>
      <TooltipProvider delayDuration={200}>{children}</TooltipProvider>
    </NuqsAdapter>
  );
}
