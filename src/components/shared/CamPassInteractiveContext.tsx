'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { toggleBundleItemPassedAction } from '@/actions/bundle.actions';
import {
  listMyConversationsPreviewAction,
  sendChatMessageAction,
  startConversationForListingAction,
  type QuickConversationThreadDto,
} from '@/actions/chat.actions';
import { toggleFavoriteListingAction } from '@/actions/wishlist.actions';
import type { AgeTier } from '@/lib/age-guard';
import {
  getCampusClusterByDistrict,
  getCampusClusterBySlug,
  HANOI_CAMPUS_CLUSTERS,
  type CampusClusterSlug,
} from '@/lib/constants/clusters';
import type { HanoiDistrict } from '@/lib/constants/hanoi';
import { stripVietnameseDiacritics } from '@/lib/utils';
import type { ListingCardDto } from '@/services/search.service';

const GUEST_BOOKMARKS_STORAGE_KEY = 'campass:guest-bookmarks:v2';

export interface InteractiveViewer {
  id: string;
  username: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  isEduVerified: boolean;
  role: 'USER' | 'MODERATOR' | 'ADMIN';
  hanoiDistrict: HanoiDistrict;
  primaryLandmarkId: number | null;
  ageTier: AgeTier;
  conversationsCount: number;
}

export interface InteractiveBundleItemDto {
  id: string;
  slug: string;
  title: string;
  priceVnd: number;
  isGiveaway: boolean;
  status: string;
  isPassed: boolean;
  condition: 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';
  imageUrl?: string;
}

export interface InteractiveBundleDto {
  id: string;
  slug: string;
  sellerId: string;
  title: string;
  description: string;
  hanoiDistrict: HanoiDistrict;
  landmarkId: number;
  landmarkShortName: string;
  landmarkName: string;
  moveOutDeadlineIso: string;
  bundleDiscountNote: string;
  sellerUsername: string;
  sellerFullName: string;
  sellerIsEduVerified: boolean;
  items: InteractiveBundleItemDto[];
}

export interface BootstrapCategoryDto {
  id: number;
  slug: string;
  name: string;
  iconName: string;
  isAcademic: boolean;
  requiresAdult18Plus: boolean;
}

export interface BootstrapLandmarkDto {
  id: number;
  slug: string;
  name: string;
  shortName: string;
  district: HanoiDistrict;
  isMinorSafeSpot: boolean;
  safeSpotHint: string;
}

export interface CamPassBootstrapPayload {
  viewer: InteractiveViewer | null;
  authConfig: {
    allowLocalDemo: boolean;
    supabaseConfigured: boolean;
  };
  listings: ListingCardDto[];
  bundles: InteractiveBundleDto[];
  savedListingIds: string[];
  categories: BootstrapCategoryDto[];
  landmarks: BootstrapLandmarkDto[];
}

export interface UnifiedFilterState {
  query: string;
  cluster: CampusClusterSlug;
  district: HanoiDistrict | '';
  category: string;
  onlyFree: boolean;
  under100k: boolean;
  onlyEdu: boolean;
  onlyLikeNew: boolean;
  sort: 'newest' | 'price_asc' | 'price_desc';
}

const DEFAULT_FILTER: UnifiedFilterState = {
  query: '',
  cluster: 'all',
  district: '',
  category: '',
  onlyFree: false,
  under100k: false,
  onlyEdu: false,
  onlyLikeNew: false,
  sort: 'newest',
};

interface GuestBookmarksPayload {
  listingIds: string[];
  bundleIds: string[];
}

function readGuestBookmarks(): GuestBookmarksPayload {
  if (typeof window === 'undefined') {
    return { listingIds: [], bundleIds: [] };
  }
  try {
    const raw = window.localStorage.getItem(GUEST_BOOKMARKS_STORAGE_KEY);
    if (!raw) return { listingIds: [], bundleIds: [] };
    const parsed = JSON.parse(raw) as Partial<GuestBookmarksPayload>;
    return {
      listingIds: Array.isArray(parsed.listingIds) ? parsed.listingIds : [],
      bundleIds: Array.isArray(parsed.bundleIds) ? parsed.bundleIds : [],
    };
  } catch {
    return { listingIds: [], bundleIds: [] };
  }
}

function writeGuestBookmarks(payload: GuestBookmarksPayload): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      GUEST_BOOKMARKS_STORAGE_KEY,
      JSON.stringify(payload)
    );
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Single Source of Truth filter function hoạt động trên dữ liệu thật từ PostgreSQL.
 */
export function filterAndSortListings(
  allListings: ListingCardDto[],
  filter: UnifiedFilterState
): ListingCardDto[] {
  const clusterConfig = getCampusClusterBySlug(filter.cluster);
  const effectiveDistrict = filter.district || clusterConfig.district;
  const normalizedQuery = filter.query.trim()
    ? stripVietnameseDiacritics(filter.query).toLowerCase().trim()
    : '';
  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);

  const filtered = allListings.filter((item) => {
    if (effectiveDistrict && item.hanoiDistrict !== effectiveDistrict) {
      return false;
    }
    if (filter.category && item.categorySlug !== filter.category) {
      return false;
    }
    if (filter.onlyFree && !(item.isGiveaway || item.priceVnd <= 0)) {
      return false;
    }
    if (filter.under100k && item.priceVnd > 100000) {
      return false;
    }
    if (filter.onlyEdu && !item.sellerIsEduVerified) {
      return false;
    }
    if (filter.onlyLikeNew && item.condition !== 'LIKE_NEW') {
      return false;
    }
    if (tokens.length > 0) {
      const haystack = stripVietnameseDiacritics(
        [
          item.title,
          item.description,
          item.categoryName,
          item.landmarkShortName,
          item.landmarkName,
          item.sellerFullName,
          item.sellerUsername,
          item.academicMeta?.courseCode ?? '',
          item.academicMeta?.universityShortName ?? '',
          item.academicMeta?.examTag ?? '',
        ].join(' ')
      ).toLowerCase();
      for (const tk of tokens) {
        if (!haystack.includes(tk)) return false;
      }
    }
    return true;
  });

  const sorted = [...filtered];
  if (filter.sort === 'price_asc') {
    sorted.sort((a, b) => a.priceVnd - b.priceVnd);
  } else if (filter.sort === 'price_desc') {
    sorted.sort((a, b) => b.priceVnd - a.priceVnd);
  } else {
    sorted.sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }
  return sorted;
}

interface CamPassInteractiveContextValue {
  // Real Server-Backed Core Data
  viewer: InteractiveViewer | null;
  authConfig: {
    allowLocalDemo: boolean;
    supabaseConfigured: boolean;
  };
  categories: BootstrapCategoryDto[];
  landmarks: BootstrapLandmarkDto[];
  allListings: ListingCardDto[];
  allBundles: InteractiveBundleDto[];
  filteredListings: ListingCardDto[];
  clusterCounts: Record<string, number>;
  savedListingIds: string[];
  savedBundleIds: string[];
  totalSavedCount: number;
  chatThreads: QuickConversationThreadDto[];
  chatLoading: boolean;

  // Filter State
  filter: UnifiedFilterState;
  setFilterPatch: (patch: Partial<UnifiedFilterState>) => void;
  resetFilters: () => void;
  hasActiveFilters: boolean;

  // Hydrate extra server items if needed
  mergeServerListings: (items: ListingCardDto[]) => void;

  // Real DB-Backed Interactive Actions
  toggleBundleItemPassed: (bundleId: string, itemId: string) => Promise<void>;
  toggleSaveListing: (listingId: string, title?: string) => void;
  toggleSaveBundle: (bundleId: string, title?: string) => void;
  refreshChatThreads: () => Promise<void>;
  startOrOpenChat: (listing: ListingCardDto, initialMessage?: string) => Promise<void>;
  sendQuickChatMessage: (threadId: string, text: string) => Promise<void>;

  // Global Modals & Drawers
  postModalOpen: boolean;
  postModalTab: 'single' | 'bundle';
  openPostModal: (tab?: 'single' | 'bundle') => void;
  setPostModalOpen: (open: boolean) => void;

  activeListingId: string | null;
  openListingDetail: (idOrSlug: string) => void;
  closeListingDetail: () => void;

  activeBundleId: string | null;
  openBundleDetail: (idOrSlug: string) => void;
  closeBundleDetail: () => void;

  savedDrawerOpen: boolean;
  savedDrawerTab: 'listings' | 'bundles';
  openSavedDrawer: (tab?: 'listings' | 'bundles') => void;
  setSavedDrawerOpen: (open: boolean) => void;
  setSavedDrawerTab: (tab: 'listings' | 'bundles') => void;

  loginModalOpen: boolean;
  setLoginModalOpen: (open: boolean) => void;

  safetyModalOpen: boolean;
  setSafetyModalOpen: (open: boolean) => void;

  messagesDrawerOpen: boolean;
  activeChatThreadId: string | null;
  setMessagesDrawerOpen: (open: boolean) => void;
  setActiveChatThreadId: (id: string | null) => void;
}

const CamPassInteractiveContext =
  createContext<CamPassInteractiveContextValue | null>(null);

export function CamPassInteractiveProvider({
  bootstrap,
  children,
}: {
  bootstrap: CamPassBootstrapPayload;
  children: React.ReactNode;
}): React.JSX.Element {
  const router = useRouter();

  const [allListings, setAllListings] = useState<ListingCardDto[]>(
    bootstrap.listings
  );
  const [allBundles, setAllBundles] = useState<InteractiveBundleDto[]>(
    bootstrap.bundles
  );
  const [serverSavedIds, setServerSavedIds] = useState<string[]>(
    bootstrap.savedListingIds
  );
  const [guestBookmarks, setGuestBookmarks] = useState<GuestBookmarksPayload>({
    listingIds: [],
    bundleIds: [],
  });
  const [bookmarksHydrated, setBookmarksHydrated] = useState(false);

  const [chatThreads, setChatThreads] = useState<QuickConversationThreadDto[]>(
    []
  );
  const [chatLoading, setChatLoading] = useState(false);
  const [filter, setFilter] = useState<UnifiedFilterState>(DEFAULT_FILTER);

  // Modal & Drawer controls
  const [postModalOpen, setPostModalOpen] = useState(false);
  const [postModalTab, setPostModalTab] = useState<'single' | 'bundle'>('single');
  const [activeListingId, setActiveListingId] = useState<string | null>(null);
  const [activeBundleId, setActiveBundleId] = useState<string | null>(null);
  const [savedDrawerOpen, setSavedDrawerOpen] = useState(false);
  const [savedDrawerTab, setSavedDrawerTab] = useState<'listings' | 'bundles'>(
    'listings'
  );
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [safetyModalOpen, setSafetyModalOpen] = useState(false);
  const [messagesDrawerOpen, setMessagesDrawerOpen] = useState(false);
  const [activeChatThreadId, setActiveChatThreadId] = useState<string | null>(
    null
  );

  // Keep client store 100% synced with fresh Server Component props on every router.refresh() / navigation
  useEffect(() => {
    setAllListings(bootstrap.listings);
  }, [bootstrap.listings]);

  useEffect(() => {
    setAllBundles(bootstrap.bundles);
  }, [bootstrap.bundles]);

  useEffect(() => {
    setServerSavedIds(bootstrap.savedListingIds);
  }, [bootstrap.savedListingIds]);

  // Clear stale chat threads when viewer signs out
  useEffect(() => {
    if (!bootstrap.viewer) {
      setChatThreads([]);
      setActiveChatThreadId(null);
    }
  }, [bootstrap.viewer]);

  useEffect(() => {
    setGuestBookmarks(readGuestBookmarks());
    setBookmarksHydrated(true);
  }, []);

  useEffect(() => {
    if (!bookmarksHydrated) return;
    writeGuestBookmarks(guestBookmarks);
  }, [guestBookmarks, bookmarksHydrated]);

  const savedListingIds = bootstrap.viewer
    ? serverSavedIds
    : guestBookmarks.listingIds;
  const savedBundleIds = guestBookmarks.bundleIds;

  const mergeServerListings = useCallback((items: ListingCardDto[]) => {
    if (items.length === 0) return;
    setAllListings((prev) => {
      const byId = new Map<string, ListingCardDto>();
      for (const it of items) {
        byId.set(it.id, it);
      }
      for (const existing of prev) {
        if (!byId.has(existing.id)) {
          byId.set(existing.id, existing);
        }
      }
      return Array.from(byId.values());
    });
  }, []);

  const filteredListings = useMemo(
    () => filterAndSortListings(allListings, filter),
    [allListings, filter]
  );

  const clusterCounts = useMemo<Record<string, number>>(() => {
    const counts: Record<string, number> = { all: allListings.length };
    for (const cl of HANOI_CAMPUS_CLUSTERS) {
      if (cl.district) {
        counts[cl.district] = 0;
        counts[cl.slug] = 0;
      }
    }
    for (const item of allListings) {
      counts[item.hanoiDistrict] = (counts[item.hanoiDistrict] ?? 0) + 1;
      const cl = getCampusClusterByDistrict(item.hanoiDistrict);
      if (cl.slug !== 'all') {
        counts[cl.slug] = (counts[cl.slug] ?? 0) + 1;
      }
    }
    return counts;
  }, [allListings]);

  const hasActiveFilters = Boolean(
    filter.query.trim() ||
      filter.cluster !== 'all' ||
      filter.district ||
      filter.category ||
      filter.onlyFree ||
      filter.under100k ||
      filter.onlyEdu ||
      filter.onlyLikeNew
  );

  const setFilterPatch = useCallback((patch: Partial<UnifiedFilterState>) => {
    setFilter((prev) => {
      const next = { ...prev, ...patch };
      // When user explicitly picks a cluster, clear manual district override unless district was explicitly passed
      if (patch.cluster !== undefined && patch.district === undefined) {
        next.district = '';
      }
      return next;
    });
  }, []);

  const resetFilters = useCallback(() => {
    setFilter(DEFAULT_FILTER);
  }, []);

  const openPostModal = useCallback(
    (tab: 'single' | 'bundle' = 'single') => {
      if (!bootstrap.viewer) {
        setPostModalTab(tab);
        setLoginModalOpen(true);
        toast.info('Đăng nhập nhanh để đăng tin pass đồ hoặc tạo Combo chuyển trọ.');
        return;
      }
      setPostModalTab(tab);
      setPostModalOpen(true);
    },
    [bootstrap.viewer]
  );

  const openSavedDrawer = useCallback((tab?: 'listings' | 'bundles') => {
    if (tab) {
      setSavedDrawerTab(tab);
    }
    setSavedDrawerOpen(true);
  }, []);

  const openListingDetail = useCallback((idOrSlug: string) => {
    setActiveListingId(idOrSlug);
  }, []);

  const closeListingDetail = useCallback(() => {
    setActiveListingId(null);
  }, []);

  const openBundleDetail = useCallback((idOrSlug: string) => {
    setActiveBundleId(idOrSlug);
  }, []);

  const closeBundleDetail = useCallback(() => {
    setActiveBundleId(null);
  }, []);

  const toggleBundleItemPassed = useCallback(
    async (bundleId: string, itemId: string) => {
      const targetBundle = allBundles.find((b) => b.id === bundleId);
      const targetItem = targetBundle?.items.find((i) => i.id === itemId);
      if (!targetBundle || !targetItem) return;

      if (!bootstrap.viewer) {
        setLoginModalOpen(true);
        toast.info('Vui lòng đăng nhập để quản lý Combo của bạn.');
        return;
      }

      if (bootstrap.viewer.id !== targetBundle.sellerId) {
        toast.error(
          'Chỉ chủ phòng đăng Combo này mới có quyền đánh dấu món đã pass.'
        );
        return;
      }

      const nextPassed = !targetItem.isPassed;

      // Optimistic update
      setAllBundles((prev) =>
        prev.map((b) =>
          b.id === bundleId
            ? {
                ...b,
                items: b.items.map((it) =>
                  it.id === itemId
                    ? {
                        ...it,
                        isPassed: nextPassed,
                        status: nextPassed ? 'PASSED' : 'ACTIVE',
                      }
                    : it
                ),
              }
            : b
        )
      );

      const res = await toggleBundleItemPassedAction({
        listingId: itemId,
        bundleSlug: targetBundle.slug,
        markAsPassed: nextPassed,
      });

      if (!res.ok) {
        // Rollback
        setAllBundles((prev) =>
          prev.map((b) =>
            b.id === bundleId
              ? {
                  ...b,
                  items: b.items.map((it) =>
                    it.id === itemId
                      ? {
                          ...it,
                          isPassed: targetItem.isPassed,
                          status: targetItem.status,
                        }
                      : it
                  ),
                }
              : b
          )
        );
        toast.error(res.message);
        return;
      }

      toast.success(
        nextPassed
          ? `Đã gạch ngang "${targetItem.title.slice(0, 36)}" trên hệ thống!`
          : `Đã mở lại "${targetItem.title.slice(0, 36)}"`
      );
      router.refresh();
    },
    [allBundles, bootstrap.viewer, router]
  );

  const toggleSaveListing = useCallback(
    (listingId: string, title?: string) => {
      if (bootstrap.viewer) {
        const exists = serverSavedIds.includes(listingId);
        const optimistic = exists
          ? serverSavedIds.filter((id) => id !== listingId)
          : [listingId, ...serverSavedIds];
        setServerSavedIds(optimistic);

        void (async () => {
          const res = await toggleFavoriteListingAction(listingId);
          if (!res.ok) {
            setServerSavedIds(serverSavedIds);
            toast.error(res.message);
            return;
          }
          if (res.data.favorited) {
            toast.success(
              title
                ? `Đã lưu "${title.slice(0, 38)}" vào tài khoản`
                : 'Đã lưu tin vào danh sách yêu thích'
            );
          } else {
            toast.info('Đã bỏ lưu tin này');
          }
          router.refresh();
        })();
        return;
      }

      setGuestBookmarks((prev) => {
        const exists = prev.listingIds.includes(listingId);
        const nextIds = exists
          ? prev.listingIds.filter((id) => id !== listingId)
          : [listingId, ...prev.listingIds];
        if (!exists) {
          toast.success(
            title
              ? `Đã lưu tạm "${title.slice(0, 36)}" trên trình duyệt`
              : 'Đã lưu tin vào mục đã lưu'
          );
        } else {
          toast.info('Đã bỏ lưu tin này');
        }
        return { ...prev, listingIds: nextIds };
      });
    },
    [bootstrap.viewer, serverSavedIds, router]
  );

  const toggleSaveBundle = useCallback((bundleId: string, title?: string) => {
    setGuestBookmarks((prev) => {
      const exists = prev.bundleIds.includes(bundleId);
      const next = exists
        ? prev.bundleIds.filter((id) => id !== bundleId)
        : [bundleId, ...prev.bundleIds];
      if (!exists) {
        toast.success(
          title
            ? `Đã lưu Combo "${title.slice(0, 36)}"`
            : 'Đã lưu Combo chuyển trọ'
        );
      } else {
        toast.info('Đã bỏ lưu Combo này');
      }
      return { ...prev, bundleIds: next };
    });
  }, []);

  const refreshChatThreads = useCallback(async () => {
    if (!bootstrap.viewer) {
      setChatThreads([]);
      return;
    }
    setChatLoading(true);
    try {
      const res = await listMyConversationsPreviewAction();
      if (res.ok) {
        setChatThreads(res.data);
      }
    } finally {
      setChatLoading(false);
    }
  }, [bootstrap.viewer]);

  // Auto-load real conversations from PostgreSQL whenever Messages Drawer opens
  useEffect(() => {
    if (messagesDrawerOpen && bootstrap.viewer) {
      void refreshChatThreads();
    }
  }, [messagesDrawerOpen, bootstrap.viewer, refreshChatThreads]);

  const startOrOpenChat = useCallback(
    async (listing: ListingCardDto, initialMessage?: string) => {
      if (!bootstrap.viewer) {
        setLoginModalOpen(true);
        toast.info('Đăng nhập để nhắn tin trực tiếp với người đăng.');
        return;
      }

      if (bootstrap.viewer.id === listing.sellerId) {
        toast.info('Đây là tin đăng của bạn — đang mở hộp thư tin nhắn.');
        router.push('/messages');
        return;
      }

      setChatLoading(true);
      try {
        const res = await startConversationForListingAction({
          listingId: listing.id,
          initialMessage,
        });
        if (!res.ok) {
          toast.error(res.message);
          return;
        }

        await refreshChatThreads();
        setActiveChatThreadId(res.data.conversationId);
        setMessagesDrawerOpen(true);
        router.refresh();
      } finally {
        setChatLoading(false);
      }
    },
    [bootstrap.viewer, refreshChatThreads, router]
  );

  const sendQuickChatMessage = useCallback(
    async (threadId: string, text: string) => {
      const clean = text.trim();
      if (!clean) return;
      if (!bootstrap.viewer) {
        setLoginModalOpen(true);
        return;
      }

      const res = await sendChatMessageAction({
        conversationId: threadId,
        content: clean,
        messageType: 'TEXT',
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      setChatThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? {
                ...t,
                lastMessageAtIso: res.data.createdAt,
                messages: [
                  ...t.messages,
                  {
                    id: res.data.id,
                    senderId: bootstrap.viewer!.id,
                    content: res.data.content,
                    createdAtIso: res.data.createdAt,
                  },
                ],
              }
            : t
        )
      );
      router.refresh();
    },
    [bootstrap.viewer, router]
  );

  const totalSavedCount = savedListingIds.length + savedBundleIds.length;

  const value = useMemo<CamPassInteractiveContextValue>(
    () => ({
      viewer: bootstrap.viewer,
      authConfig: bootstrap.authConfig,
      categories: bootstrap.categories,
      landmarks: bootstrap.landmarks,
      allListings,
      allBundles,
      filteredListings,
      clusterCounts,
      savedListingIds,
      savedBundleIds,
      totalSavedCount,
      chatThreads,
      chatLoading,

      filter,
      setFilterPatch,
      resetFilters,
      hasActiveFilters,

      mergeServerListings,
      toggleBundleItemPassed,
      toggleSaveListing,
      toggleSaveBundle,
      refreshChatThreads,
      startOrOpenChat,
      sendQuickChatMessage,

      postModalOpen,
      postModalTab,
      openPostModal,
      setPostModalOpen,

      activeListingId,
      openListingDetail,
      closeListingDetail,

      activeBundleId,
      openBundleDetail,
      closeBundleDetail,

      savedDrawerOpen,
      savedDrawerTab,
      openSavedDrawer,
      setSavedDrawerOpen,
      setSavedDrawerTab,

      loginModalOpen,
      setLoginModalOpen,

      safetyModalOpen,
      setSafetyModalOpen,

      messagesDrawerOpen,
      activeChatThreadId,
      setMessagesDrawerOpen,
      setActiveChatThreadId,
    }),
    [
      bootstrap.viewer,
      bootstrap.authConfig,
      bootstrap.categories,
      bootstrap.landmarks,
      allListings,
      allBundles,
      filteredListings,
      clusterCounts,
      savedListingIds,
      savedBundleIds,
      totalSavedCount,
      chatThreads,
      chatLoading,
      filter,
      setFilterPatch,
      resetFilters,
      hasActiveFilters,
      mergeServerListings,
      toggleBundleItemPassed,
      toggleSaveListing,
      toggleSaveBundle,
      refreshChatThreads,
      startOrOpenChat,
      sendQuickChatMessage,
      postModalOpen,
      postModalTab,
      openPostModal,
      activeListingId,
      openListingDetail,
      closeListingDetail,
      activeBundleId,
      openBundleDetail,
      closeBundleDetail,
      savedDrawerOpen,
      savedDrawerTab,
      openSavedDrawer,
      loginModalOpen,
      safetyModalOpen,
      messagesDrawerOpen,
      activeChatThreadId,
    ]
  );

  return (
    <CamPassInteractiveContext.Provider value={value}>
      {children}
    </CamPassInteractiveContext.Provider>
  );
}

export function useCamPassStore(): CamPassInteractiveContextValue {
  const ctx = useContext(CamPassInteractiveContext);
  if (!ctx) {
    throw new Error(
      'useCamPassStore must be used inside CamPassInteractiveProvider'
    );
  }
  return ctx;
}
