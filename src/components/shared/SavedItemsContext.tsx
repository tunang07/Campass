'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';
import {
  syncGuestFavoritesAction,
  toggleFavoriteListingAction,
} from '@/actions/wishlist.actions';

export const GUEST_SAVED_KEY = 'campass:saved-listings:v2';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface SavedItemsContextValue {
  isAuthenticated: boolean;
  savedIds: ReadonlySet<string>;
  savedCount: number;
  isSaved: (listingId: string) => boolean;
  toggleSave: (listingId: string, title?: string) => void;
  hydrateAuthState: (authenticated: boolean, serverSavedIds: string[]) => void;
}

const SavedItemsContext = createContext<SavedItemsContextValue>({
  isAuthenticated: false,
  savedIds: new Set<string>(),
  savedCount: 0,
  isSaved: () => false,
  toggleSave: () => undefined,
  hydrateAuthState: () => undefined,
});

function readGuestSavedUuids(): string[] {
  try {
    const raw = window.localStorage.getItem(GUEST_SAVED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed.filter(
          (v): v is string => typeof v === 'string' && UUID_REGEX.test(v.trim())
        )
      )
    ).slice(0, 50);
  } catch {
    return [];
  }
}

export function SavedItemsProvider({
  initialSavedIds = [],
  isAuthenticated: initialAuthenticated = false,
  children,
}: {
  initialSavedIds?: string[];
  isAuthenticated?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  const [isAuthenticated, setIsAuthenticated] =
    useState<boolean>(initialAuthenticated);
  const [serverSavedIds, setServerSavedIds] =
    useState<string[]>(initialSavedIds);
  const [savedIds, setSavedIds] = useState<Set<string>>(
    () => new Set(initialAuthenticated ? initialSavedIds : [])
  );
  const hasSyncedGuestRef = useRef(false);

  const hydrateAuthState = useCallback(
    (authenticated: boolean, nextSavedIds: string[]) => {
      setIsAuthenticated(authenticated);
      setServerSavedIds((prev) => {
        if (
          prev.length === nextSavedIds.length &&
          prev.every((id, idx) => id === nextSavedIds[idx])
        ) {
          return prev;
        }
        return nextSavedIds;
      });
    },
    []
  );

  useEffect(() => {
    if (!isAuthenticated) {
      hasSyncedGuestRef.current = false;
      setSavedIds(new Set(readGuestSavedUuids()));
      return;
    }

    const baseSet = new Set(serverSavedIds);
    const guestIds = readGuestSavedUuids();

    if (guestIds.length === 0 || hasSyncedGuestRef.current) {
      setSavedIds(baseSet);
      try {
        if (
          window.localStorage.getItem(GUEST_SAVED_KEY) !== null &&
          guestIds.length === 0
        ) {
          window.localStorage.removeItem(GUEST_SAVED_KEY);
        }
      } catch {
        // Ignore storage errors
      }
      return;
    }

    // Chốt chặn #6: Tự động đồng bộ 1 lần tin khách đã thả tim sang tài khoản rồi dọn sạch cache khách
    hasSyncedGuestRef.current = true;
    const optimisticMerged = new Set([...baseSet, ...guestIds]);
    setSavedIds(optimisticMerged);

    void syncGuestFavoritesAction(guestIds).then((res) => {
      if (!res.ok) {
        hasSyncedGuestRef.current = false;
        return;
      }
      try {
        window.localStorage.removeItem(GUEST_SAVED_KEY);
      } catch {
        // Ignore storage errors
      }
      setSavedIds(new Set(res.data.totalSavedIds));
      if (res.data.syncedCount > 0) {
        toast.success(
          `Đã đồng bộ tự động ${res.data.syncedCount} tin bạn đã thả tim vào tài khoản!`
        );
      }
    });
  }, [isAuthenticated, serverSavedIds]);

  const toggleSave = useCallback(
    (listingId: string, _title?: string) => {
      void _title;
      const wasSaved = savedIds.has(listingId);
      const next = new Set(savedIds);
      if (wasSaved) next.delete(listingId);
      else next.add(listingId);
      setSavedIds(next);

      if (!isAuthenticated) {
        try {
          window.localStorage.setItem(
            GUEST_SAVED_KEY,
            JSON.stringify(Array.from(next).slice(0, 50))
          );
        } catch {
          // Ignore quota errors
        }
        toast.success(
          wasSaved ? 'Đã bỏ lưu tin' : 'Đã lưu vào danh sách của bạn'
        );
        return;
      }

      void toggleFavoriteListingAction(listingId).then((res) => {
        if (!res.ok) {
          setSavedIds((curr) => {
            const rb = new Set(curr);
            if (wasSaved) rb.add(listingId);
            else rb.delete(listingId);
            return rb;
          });
          toast.error(res.message);
          return;
        }
        toast.success(
          res.data.favorited ? 'Đã lưu vào danh sách của bạn' : 'Đã bỏ lưu tin'
        );
      });
    },
    [isAuthenticated, savedIds]
  );

  const value = useMemo<SavedItemsContextValue>(
    () => ({
      isAuthenticated,
      savedIds,
      savedCount: savedIds.size,
      isSaved: (id) => savedIds.has(id),
      toggleSave,
      hydrateAuthState,
    }),
    [isAuthenticated, savedIds, toggleSave, hydrateAuthState]
  );

  return (
    <SavedItemsContext.Provider value={value}>
      {children}
    </SavedItemsContext.Provider>
  );
}

export function useSavedItems(): SavedItemsContextValue {
  return useContext(SavedItemsContext);
}
