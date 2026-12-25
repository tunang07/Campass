'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { syncGuestFavoritesAction, toggleFavoriteListingAction } from '@/actions/wishlist.actions';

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

interface SavedItemsStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => ReadonlySet<string>;
  toggleSave: (listingId: string, title?: string) => void;
}

const EMPTY_SET: ReadonlySet<string> = new Set<string>();

const SavedItemsContext = createContext<SavedItemsContextValue>({
  isAuthenticated: false,
  isAuthHydrated: false,
  savedIds: EMPTY_SET,
  savedCount: 0,
  isSaved: () => false,
  toggleSave: () => undefined,
  hydrateAuthState: () => undefined,
});

const SavedItemsStoreContext = createContext<SavedItemsStore>({
  subscribe: () => () => undefined,
  getSnapshot: () => EMPTY_SET,
  toggleSave: () => undefined,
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
    if (currentOptimistic.has(inFlightId)) merged.add(inFlightId);
    else merged.delete(inFlightId);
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
  const [isAuthenticated, setIsAuthenticated] = useState(initialAuthenticated);
  const [isAuthHydrated, setIsAuthHydrated] = useState(initialAuthenticated);
  const [serverSavedIds, setServerSavedIds] = useState<string[]>(initialSavedIds);
  const [savedIds, setSavedIdsState] = useState<Set<string>>(
    () => new Set(initialAuthenticated ? initialSavedIds : [])
  );

  const savedIdsRef = useRef<Set<string>>(savedIds);
  const isAuthenticatedRef = useRef<boolean>(initialAuthenticated);
  const listenersRef = useRef<Set<() => void>>(new Set());
  const inFlightIdsRef = useRef<Set<string>>(new Set());
  const hasSyncedGuestRef = useRef(false);
  const preAuthGuestIdsRef = useRef<string[] | null>(null);

  useEffect(() => {
    isAuthenticatedRef.current = isAuthenticated;
  }, [isAuthenticated]);

  const setSavedIds = useCallback(
    (updater: Set<string> | ((curr: Set<string>) => Set<string>)) => {
      setSavedIdsState((curr) => {
        const next = typeof updater === 'function' ? updater(curr) : updater;
        savedIdsRef.current = next;
        for (const listener of listenersRef.current) listener();
        return next;
      });
    },
    []
  );

  const hydrateAuthState = useCallback((authenticated: boolean, nextSavedIds: string[]) => {
    if (authenticated && preAuthGuestIdsRef.current === null) {
      preAuthGuestIdsRef.current = readGuestSavedUuids();
    } else if (!authenticated) {
      preAuthGuestIdsRef.current = null;
    }
    setIsAuthHydrated(true);
    setIsAuthenticated(authenticated);
    setServerSavedIds((prev) =>
      prev.length === nextSavedIds.length && prev.every((id, idx) => id === nextSavedIds[idx])
        ? prev
        : nextSavedIds
    );
  }, []);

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

    void syncGuestFavoritesAction(genuineGuestIds)
      .then((res) => {
        if (!res.ok) {
          hasSyncedGuestRef.current = false;
          preAuthGuestIdsRef.current = genuineGuestIds;
          toast.error(
            res.message || 'Chưa thể đồng bộ danh sách tin đã lưu lúc này.'
          );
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
            `Đã đồng bộ tự động ${res.data.syncedCount} tin bạn đã lưu vào tài khoản.`
          );
        }
      })
      .catch(() => {
        hasSyncedGuestRef.current = false;
        preAuthGuestIdsRef.current = genuineGuestIds;
        toast.error(
          'Mất kết nối khi đồng bộ tin đã lưu. Danh sách tạm trên máy vẫn được giữ nguyên.'
        );
      });
  }, [isAuthenticated, serverSavedIds, setSavedIds]);

  const toggleSave = useCallback(
    (listingId: string, _title?: string) => {
      void _title;
      const currentSet = savedIdsRef.current;
      const wasSaved = currentSet.has(listingId);
      const next = new Set(currentSet);
      if (wasSaved) next.delete(listingId);
      else next.add(listingId);
      setSavedIds(next);

      if (!isAuthenticatedRef.current) {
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

      const rollback = () => {
        setSavedIds((curr) => {
          const rb = new Set(curr);
          if (wasSaved) rb.add(listingId);
          else rb.delete(listingId);
          return rb;
        });
      };

      inFlightIdsRef.current.add(listingId);
      void toggleFavoriteListingAction(listingId)
        .then((res) => {
          if (!res.ok) {
            rollback();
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
        .catch(() => {
          rollback();
          toast.error('Mất kết nối mạng — chưa thể cập nhật danh sách tin đã lưu.');
        })
        .finally(() => {
          inFlightIdsRef.current.delete(listingId);
        });
    },
    [setSavedIds]
  );

  const store = useMemo<SavedItemsStore>(
    () => ({
      subscribe: (listener) => {
        listenersRef.current.add(listener);
        return () => {
          listenersRef.current.delete(listener);
        };
      },
      getSnapshot: () => savedIdsRef.current,
      toggleSave,
    }),
    [toggleSave]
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
    <SavedItemsStoreContext.Provider value={store}>
      <SavedItemsContext.Provider value={value}>
        {children}
      </SavedItemsContext.Provider>
    </SavedItemsStoreContext.Provider>
  );
}

export function useSavedItems(): SavedItemsContextValue {
  return useContext(SavedItemsContext);
}

export function useIsListingSaved(listingId: string): boolean {
  const store = useContext(SavedItemsStoreContext);
  return useSyncExternalStore(
    store.subscribe,
    () => store.getSnapshot().has(listingId),
    () => false
  );
}

export function useSavedItemsToggle(): (
  listingId: string,
  title?: string
) => void {
  return useContext(SavedItemsStoreContext).toggleSave;
}
