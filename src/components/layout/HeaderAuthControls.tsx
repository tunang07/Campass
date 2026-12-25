'use client';

import React, { useEffect, useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  ArrowLeftRight,
  BadgeCheck,
  BookMarked,
  CalendarCheck,
  ChevronDown,
  Coins,
  LayoutDashboard,
  LogOut,
  Megaphone,
  MessageSquare,
  PackageOpen,
  Settings,
  Shield,
  ShieldCheck,
  Tag,
} from 'lucide-react';
import { signOutAction } from '@/actions/auth.actions';
import {
  CHAT_READ_UPDATED_EVENT,
  isConversationUnread,
  readChatReadMap,
  type ChatReadMap,
} from '@/lib/chat-read-state';
import type { HanoiDistrict } from '@/lib/constants/locations';
import type { UnreadChatCandidate } from '@/lib/dal/unread-chat';
import { formatUsernameHandle, getInitials } from '@/lib/utils';
import { useSavedItems } from '@/components/shared/SavedItemsContext';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export interface HeaderViewerInfo {
  id: string;
  username: string;
  fullName: string;
  avatarUrl: string | null;
  isEduVerified: boolean;
  role: 'USER' | 'MODERATOR' | 'ADMIN';
  hanoiDistrict: HanoiDistrict;
  unreadChatCandidates: UnreadChatCandidate[];
}

export function HeaderAuthControls({
  viewer,
  unreadCount,
  savedIds,
}: {
  viewer: HeaderViewerInfo | null;
  unreadCount: number;
  savedIds?: string[];
}): React.JSX.Element {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { hydrateAuthState } = useSavedItems();
  const [signingOut, startSignOut] = useTransition();
  const [chatReadMap, setChatReadMap] = useState<ChatReadMap>({});

  const activeChatParam =
    searchParams.get('c') ??
    searchParams.get('conversationId') ??
    searchParams.get('listingId');

  useEffect(() => {
    if (savedIds !== undefined) {
      hydrateAuthState(Boolean(viewer), savedIds);
    }
  }, [viewer, savedIds, hydrateAuthState]);

  useEffect(() => {
    const syncReadMap = () => setChatReadMap(readChatReadMap());
    syncReadMap();
    window.addEventListener(CHAT_READ_UPDATED_EVENT, syncReadMap);
    window.addEventListener('storage', syncReadMap);
    return () => {
      window.removeEventListener(CHAT_READ_UPDATED_EVENT, syncReadMap);
      window.removeEventListener('storage', syncReadMap);
    };
  }, []);

  const hasUnreadMessages = useMemo(() => {
    if (!viewer || unreadCount <= 0) return false;
    if (viewer.unreadChatCandidates.length === 0) {
      return unreadCount > 0;
    }
    return viewer.unreadChatCandidates.some((cand) => {
      if (pathname === '/messages' && activeChatParam === cand.conversationId) {
        return false;
      }
      return isConversationUnread(
        cand.conversationId,
        cand.lastIncomingAtIso,
        chatReadMap
      );
    });
  }, [viewer, unreadCount, chatReadMap, pathname, activeChatParam]);

  const handleSignOut = () => {
    startSignOut(async () => {
      try {
        const res = await signOutAction();
        if (!res.ok) {
          toast.error(res.message);
          return;
        }
        hydrateAuthState(false, []);
        toast.success('Đã đăng xuất');
        router.push('/');
        router.refresh();
      } catch {
        toast.error('Không thể kết nối máy chủ để đăng xuất. Vui lòng thử lại.');
      }
    });
  };

  return (
    <>
      <Link
        href="/messages"
        aria-label={hasUnreadMessages ? 'Tin nhắn chưa đọc' : 'Tin nhắn'}
        className="relative inline-flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-lg text-[#57534E] transition-colors hover:bg-[#F5F3EE] hover:text-[#1C1917]"
      >
        <MessageSquare className="h-[18px] w-[18px]" strokeWidth={1.75} />
        {hasUnreadMessages ? (
          <span
            aria-hidden="true"
            className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[#B45309] ring-2 ring-[#FAF9F6]"
          />
        ) : null}
      </Link>

      {viewer ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Tài khoản"
              className="hidden h-10 items-center gap-2 rounded-lg border border-[#E7E5E0] bg-white px-2 text-xs font-medium text-[#1C1917] shadow-[0_1px_2px_rgba(28,25,23,0.04)] transition-colors hover:border-[#D6D3CD] hover:shadow-sm sm:inline-flex cursor-pointer"
            >
              <Avatar className="h-6 w-6">
                {viewer.avatarUrl ? (
                  <AvatarImage src={viewer.avatarUrl} alt={viewer.fullName} />
                ) : null}
                <AvatarFallback className="bg-[#F5F3EE] text-[10px] font-semibold text-[#57534E]">
                  {getInitials(viewer.fullName)}
                </AvatarFallback>
              </Avatar>
              <span className="hidden max-w-[96px] truncate xl:inline">
                {viewer.fullName}
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-[#78716C]" strokeWidth={1.75} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuLabel className="space-y-0.5 normal-case tracking-normal">
              <p className="flex items-center gap-1 truncate text-xs font-semibold text-[#1C1917]">
                <span className="truncate">{viewer.fullName}</span>
                {viewer.isEduVerified ? (
                  <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#065F46]" />
                ) : null}
              </p>
              <p className="truncate text-[11px] font-normal text-[#78716C]">
                {formatUsernameHandle(viewer.username)}
              </p>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/dashboard" className="cursor-pointer text-xs">
                <LayoutDashboard className="h-3.5 w-3.5" strokeWidth={1.75} />
                Tổng quan
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/dashboard/listings" className="cursor-pointer text-xs">
                <Tag className="h-3.5 w-3.5" strokeWidth={1.75} />
                Tin đăng của tôi
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/dashboard/bundles" className="cursor-pointer text-xs">
                <PackageOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                Combo dọn phòng
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/appointments" className="cursor-pointer text-xs">
                <CalendarCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
                Lịch hẹn xem đồ
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/book-swap" className="cursor-pointer text-xs">
                <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                Đổi sách theo mã môn
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/wanted" className="cursor-pointer text-xs">
                <Megaphone className="h-3.5 w-3.5" strokeWidth={1.75} />
                Bảng tin Cần tìm
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/dashboard/wishlist" className="cursor-pointer text-xs">
                <BookMarked className="h-3.5 w-3.5" strokeWidth={1.75} />
                Săn giáo trình
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/dashboard/camcoin" className="cursor-pointer text-xs">
                <Coins className="h-3.5 w-3.5" strokeWidth={1.75} />
                Ví CamCoin
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link
                href="/dashboard/verification"
                className="cursor-pointer text-xs"
              >
                <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
                Xác thực .edu.vn
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/dashboard/profile" className="cursor-pointer text-xs">
                <Settings className="h-3.5 w-3.5" strokeWidth={1.75} />
                Hồ sơ &amp; Bảo mật
              </Link>
            </DropdownMenuItem>
            {viewer.role === 'ADMIN' || viewer.role === 'MODERATOR' ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link
                    href="/admin"
                    className="cursor-pointer text-xs font-semibold text-[#065F46]"
                  >
                    <Shield className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Khu vực quản trị
                  </Link>
                </DropdownMenuItem>
              </>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={signingOut}
              onSelect={handleSignOut}
              className="cursor-pointer text-xs text-[#DC2626] focus:text-[#DC2626]"
            >
              <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
              Đăng xuất
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <Link
          href="/login"
          className="hidden h-10 items-center rounded-lg px-3 text-xs font-medium text-[#57534E] transition-colors hover:bg-[#F5F3EE] hover:text-[#1C1917] sm:inline-flex"
        >
          Đăng nhập
        </Link>
      )}
    </>
  );
}
