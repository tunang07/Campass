import type { HanoiDistrict } from '@/lib/constants/locations';

export const HANOI_LANDMARK_DISTRICT_BY_SLUG: Readonly<
  Record<string, HanoiDistrict>
> = {
  'metro-2a-cat-linh': 'DONG_DA',
  'metro-2a-la-thanh': 'DONG_DA',
  'metro-2a-thai-ha': 'DONG_DA',
  'metro-2a-lang': 'DONG_DA',
  'metro-2a-thuong-dinh': 'THANH_XUAN',
  'metro-2a-vanh-dai-3': 'THANH_XUAN',
  'metro-2a-phung-khoang': 'NAM_TU_LIEM',
  'metro-2a-van-quan': 'HA_DONG',
  'metro-2a-ha-dong': 'HA_DONG',
  'metro-2a-la-khe': 'HA_DONG',
  'metro-2a-van-khe': 'HA_DONG',
  'metro-2a-yen-nghia': 'HA_DONG',
  'metro-3-nhon': 'BAC_TU_LIEM',
  'metro-3-minh-khai': 'BAC_TU_LIEM',
  'metro-3-phu-dien': 'BAC_TU_LIEM',
  'metro-3-cau-dien': 'NAM_TU_LIEM',
  'metro-3-le-duc-tho': 'NAM_TU_LIEM',
  'metro-3-dhqghn': 'CAU_GIAY',
  'metro-3-chua-ha': 'CAU_GIAY',
  'metro-3-cau-giay': 'BA_DINH',
  'dh-bach-khoa-hust': 'HAI_BA_TRUNG',
  'dh-kinh-te-quoc-dan-neu': 'HAI_BA_TRUNG',
  'dh-xay-dung-huce': 'HAI_BA_TRUNG',
  'dhqghn-xuan-thuy-vnu': 'CAU_GIAY',
  'dh-su-pham-hnue': 'CAU_GIAY',
  'hv-bao-chi-tuyen-truyen-ajc': 'CAU_GIAY',
  'dh-ngoai-thuong-ftu': 'DONG_DA',
  'hv-ngoai-giao-dav': 'DONG_DA',
  'dh-luat-ha-noi-hlu': 'DONG_DA',
  'dh-thuy-loi-tlu': 'DONG_DA',
  'hv-ngan-hang-bav': 'DONG_DA',
  'dh-y-ha-noi-hmu': 'DONG_DA',
  'dh-khtn-khxhnv-thanh-xuan': 'THANH_XUAN',
  'dh-ha-noi-hanu': 'NAM_TU_LIEM',
  'hv-buu-chinh-vien-thong-ptit': 'HA_DONG',
  'dh-kien-truc-hau': 'HA_DONG',
  'dh-thuong-mai-tmu': 'CAU_GIAY',
  'dh-cong-nghiep-haui': 'BAC_TU_LIEM',
  'dh-giao-thong-van-tai-utc': 'BA_DINH',
  'dh-fpt-hoa-lac': 'THACH_THAT',
  'dhqghn-hoa-lac': 'THACH_THAT',
  'hv-nong-nghiep-vnua-vinuni': 'GIA_LAM',
  'dh-lam-nghiep-xuan-mai': 'CHUONG_MY',
  'thpt-chuyen-amsterdam': 'CAU_GIAY',
  'thpt-chu-van-an': 'TAY_HO',
  'thpt-chuyen-khtn': 'THANH_XUAN',
  'thpt-chuyen-su-pham': 'CAU_GIAY',
  'thpt-kim-lien': 'DONG_DA',
  'thpt-viet-duc': 'HOAN_KIEM',
  'thpt-phan-dinh-phung': 'BA_DINH',
  'thpt-yen-hoa': 'CAU_GIAY',
  'thpt-son-tay': 'SON_TAY',
  'nha-sach-tien-tho-xuan-thuy': 'CAU_GIAY',
  'nha-sach-fahasa-xa-dan': 'DONG_DA',
  'aeon-mall-long-bien': 'LONG_BIEN',
  'duy-tan-office-hub': 'CAU_GIAY',
};

export function getLandmarkDistrictBySlug(
  slug: string | null | undefined
): HanoiDistrict | null {
  if (!slug) return null;
  return HANOI_LANDMARK_DISTRICT_BY_SLUG[slug.trim()] ?? null;
}
