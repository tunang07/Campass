import {
  ADMIN_LISTING_STATUS_FILTERS,
  type AdminListingStatusFilter,
  type AdminUserRole,
} from '@/lib/dal/admin-types';
import { HANOI_DISTRICTS, type HanoiDistrict } from '@/lib/constants/hanoi';

export type RawSearchParams = Record<string, string | string[] | undefined>;

export function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] ?? '';
  }
  return value ?? '';
}

export function parsePageParam(value: string | string[] | undefined): number {
  const parsed = Number.parseInt(firstParam(value), 10);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.min(parsed, 10_000) : 1;
}

export function parseListingStatusParam(
  value: string | string[] | undefined
): AdminListingStatusFilter {
  const raw = firstParam(value);
  return (ADMIN_LISTING_STATUS_FILTERS as readonly string[]).includes(raw)
    ? (raw as AdminListingStatusFilter)
    : 'ALL';
}

export function parseDistrictParam(
  value: string | string[] | undefined
): HanoiDistrict | 'ALL' {
  const raw = firstParam(value);
  return (HANOI_DISTRICTS as readonly string[]).includes(raw)
    ? (raw as HanoiDistrict)
    : 'ALL';
}

export function parseBundleStatusParam(
  value: string | string[] | undefined
): 'ALL' | 'ACTIVE' | 'CLOSED' {
  const raw = firstParam(value);
  return raw === 'ACTIVE' || raw === 'CLOSED' ? raw : 'ALL';
}

export function parseEduFilterParam(
  value: string | string[] | undefined
): 'all' | 'verified' | 'unverified' {
  const raw = firstParam(value);
  return raw === 'verified' || raw === 'unverified' ? raw : 'all';
}

export function parseBannedFilterParam(
  value: string | string[] | undefined
): 'all' | 'banned' | 'active' {
  const raw = firstParam(value);
  return raw === 'banned' || raw === 'active' ? raw : 'all';
}

export function parseRoleFilterParam(
  value: string | string[] | undefined
): 'all' | AdminUserRole {
  const raw = firstParam(value);
  return raw === 'USER' || raw === 'MODERATOR' || raw === 'ADMIN' ? raw : 'all';
}

export function parseSearchQueryParam(
  value: string | string[] | undefined
): string {
  return firstParam(value).trim().slice(0, 80);
}
