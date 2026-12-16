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
  isAuthHydrated: boolean;
  savedIds: ReadonlySet<string>;
  savedCount: number;
  isSaved: (listingId: string) => boolean;
  toggleSave: (listingId: string, title?: string) => void;
  hydrateAuthState: (authenticated: boolean, serverSavedIds: string[]) => void;
}

const SavedItemsContext = createContext<SavedItemsContextValue>({
  isAuthenticated: false,
  isAuthHydrated: false,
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

function mergeServerSavedIdsPreservingInFlight(
  serverIds: Iterable<string>,
  currentOptimistic: ReadonlySet<string>,
  inFlightIds: ReadonlySet<string>
): Set<string> {
  const merged = new Set(serverIds);
  for (const inFlightId of inFlightIds) {
    if (currentOptimistic.has(inFlightId)) {
      merged.add(inFlightId);
    } else {
      merged.delete(inFlightId);
    }
  }
  return merged;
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
  const [isAuthHydrated, setIsAuthHydrated] =
    useState<boolean>(initialAuthenticated);
  const [serverSavedIds, setServerSavedIds] =
    useState<string[]>(initialSavedIds);
  const [savedIds, setSavedIds] = useState<Set<string>>(
    () => new Set(initialAuthenticated ? initialSavedIds : [])
  );

  const inFlightIdsRef = useRef<Set<string>>(new Set());
  const hasSyncedGuestRef = useRef(false);
  const preAuthGuestIdsRef = useRef<string[] | null>(null);

  const hydrateAuthState = useCallback(
    (authenticated: boolean, nextSavedIds: string[]) => {
      if (authenticated && preAuthGuestIdsRef.current === null) {
        preAuthGuestIdsRef.current = readGuestSavedUuids();
      } else if (!authenticated) {
        preAuthGuestIdsRef.current = null;
      }

      setIsAuthHydrated(true);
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
      const guestIds = readGuestSavedUuids();
      preAuthGuestIdsRef.current = guestIds;
      setSavedIds((curr) =>
        mergeServerSavedIdsPreservingInFlight(
          guestIds,
          curr,
          inFlightIdsRef.current
        )
      );
      return;
    }

    const baseSet = new Set(serverSavedIds);
    const genuineGuestIds = (
      preAuthGuestIdsRef.current ?? readGuestSavedUuids()
    ).filter((id) => UUID_REGEX.test(id));

    if (genuineGuestIds.length === 0 || hasSyncedGuestRef.current) {
      setSavedIds((curr) =>
        mergeServerSavedIdsPreservingInFlight(
          baseSet,
          curr,
          inFlightIdsRef.current
        )
      );
      try {
        if (
          window.localStorage.getItem(GUEST_SAVED_KEY) !== null &&
          genuineGuestIds.length === 0
        ) {
          window.localStorage.removeItem(GUEST_SAVED_KEY);
        }
      } catch {
        // Ignore storage errors
      }
      return;
    }

    // Đồng bộ 1 lần duy nhất các mã tin thực sự do khách vãng lai lưu vào localStorage trước khi đăng nhập
    hasSyncedGuestRef.current = true;
    preAuthGuestIdsRef.current = [];
    const combinedInitial = [...baseSet, ...genuineGuestIds];
    setSavedIds((curr) =>
      mergeServerSavedIdsPreservingInFlight(
        combinedInitial,
        curr,
        inFlightIdsRef.current
      )
    );

    void syncGuestFavoritesAction(genuineGuestIds).then((res) => {
      if (!res.ok) {
        hasSyncedGuestRef.current = false;
        preAuthGuestIdsRef.current = genuineGuestIds;
        return;
      }
      try {
        window.localStorage.removeItem(GUEST_SAVED_KEY);
      } catch {
        // Ignore storage errors
      }
      setSavedIds((curr) =>
        mergeServerSavedIdsPreservingInFlight(
          res.data.totalSavedIds,
          curr,
          inFlightIdsRef.current
        )
      );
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
        const guestArr = Array.from(next)
          .filter((id) => UUID_REGEX.test(id))
          .slice(0, 50);
        preAuthGuestIdsRef.current = guestArr;
        try {
          window.localStorage.setItem(
            GUEST_SAVED_KEY,
            JSON.stringify(guestArr)
          );
        } catch {
          // Ignore quota errors
        }
        toast.success(
          wasSaved ? 'Đã bỏ lưu tin' : 'Đã lưu vào danh sách của bạn'
        );
        return;
      }

      inFlightIdsRef.current.add(listingId);
      void toggleFavoriteListingAction(listingId)
        .then((res) => {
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
          setSavedIds((curr) => {
            const updated = new Set(curr);
            if (res.data.favorited) {
              updated.add(listingId);
            } else {
              updated.delete(listingId);
            }
            return updated;
          });
          toast.success(
            res.data.favorited
              ? 'Đã lưu vào danh sách của bạn'
              : 'Đã bỏ lưu tin'
          );
        })
        .finally(() => {
          inFlightIdsRef.current.delete(listingId);
        });
    },
    [isAuthenticated, savedIds]
  );

  const value = useMemo<SavedItemsContextValue>(
    () => ({
      isAuthenticated,
      isAuthHydrated,
      savedIds,
      savedCount: savedIds.size,
      isSaved: (id) => savedIds.has(id),
      toggleSave,
      hydrateAuthState,
    }),
    [
      isAuthenticated,
      isAuthHydrated,
      savedIds,
      toggleSave,
      hydrateAuthState,
    ]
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
