export interface GeoCoord {
  lat: number;
  lng: number;
}

export interface LandmarkGeoCandidate {
  id: number;
  slug: string;
  name: string;
  shortName: string;
  landmarkType: string;
  metroLine: string | null;
  isMinorSafeSpot: boolean;
  safeSpotHint: string;
  lat: number;
  lng: number;
}

export type MidpointStrategy =
  | 'METRO_CORRIDOR_MIDPOINT'
  | 'INNER_CITY_MIDPOINT'
  | 'SELLER_CAMPUS_GATE';

export interface MidpointRecommendation<
  T extends LandmarkGeoCandidate = LandmarkGeoCandidate,
> {
  landmark: T;
  strategy: MidpointStrategy;
  distanceFromMidpointKm: number;
  distanceFromAKm: number;
  distanceFromBKm: number;
}

const EARTH_RADIUS_KM = 6371;
const LONG_DISTANCE_SATELLITE_KM = 12;
const METRO_CORRIDOR_MAX_DETOUR_KM = 6;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Thuật toán Haversine tính khoảng cách đường chim bay (km) giữa 2 tọa độ GPS tại Hà Nội.
 */
export function haversineDistanceKm(a: GeoCoord, b: GeoCoord): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLng = Math.sin(dLng / 2);

  const h =
    sinHalfLat * sinHalfLat +
    Math.cos(lat1) * Math.cos(lat2) * sinHalfLng * sinHalfLng;

  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Number((EARTH_RADIUS_KM * c).toFixed(2));
}

export function computeGeographicMidpoint(a: GeoCoord, b: GeoCoord): GeoCoord {
  return {
    lat: (a.lat + b.lat) / 2,
    lng: (a.lng + b.lng) / 2,
  };
}

/**
 * Đề xuất 3 điểm hẹn công cộng an toàn theo địa lý thực tế Hà Nội (Audit P2 Fix):
 * - Nếu 2 bên cách nhau > 12km (VD: Nội thành <-> Hòa Lạc / Xuân Mai / Gia Lâm):
 *   KHÔNG gợi ý điểm giữa đường chim bay vô lý hay ga Metro xa xôi; ưu tiên thẳng
 *   Cổng trường / Sảnh KTX gần điểm A (nơi giữ món đồ thực tế) nhất.
 * - Nếu 2 bên cùng nội thành (<= 12km): ưu tiên trung điểm và chỉ cộng điểm thưởng Metro 2A/3
 *   (-0.25 km) khi nhà ga nằm trong bán kính thuận tiện <= 6km của CẢ hai bên.
 */
export function recommendMidpointSafeSpots<T extends LandmarkGeoCandidate>(params: {
  pointA: GeoCoord;
  pointB: GeoCoord;
  candidates: T[];
  requireMinorSafe?: boolean;
  limit?: number;
}): Array<MidpointRecommendation<T>> {
  const distanceBetweenPartiesKm = haversineDistanceKm(params.pointA, params.pointB);
  const isLongDistanceOrSatellite =
    distanceBetweenPartiesKm > LONG_DISTANCE_SATELLITE_KM;

  const anchorPoint = isLongDistanceOrSatellite
    ? params.pointA
    : computeGeographicMidpoint(params.pointA, params.pointB);

  const maxResults = params.limit ?? 3;

  const filtered = params.candidates.filter((c) =>
    params.requireMinorSafe ? c.isMinorSafeSpot : true
  );

  const scored = filtered.map((landmark) => {
    const distanceFromMidpointKm = haversineDistanceKm(anchorPoint, {
      lat: landmark.lat,
      lng: landmark.lng,
    });
    const distanceFromAKm = haversineDistanceKm(params.pointA, {
      lat: landmark.lat,
      lng: landmark.lng,
    });
    const distanceFromBKm = haversineDistanceKm(params.pointB, {
      lat: landmark.lat,
      lng: landmark.lng,
    });

    const eligibleForMetroCorridorBonus =
      !isLongDistanceOrSatellite &&
      landmark.landmarkType === 'METRO_STATION' &&
      distanceFromAKm <= METRO_CORRIDOR_MAX_DETOUR_KM &&
      distanceFromBKm <= METRO_CORRIDOR_MAX_DETOUR_KM;

    const metroBonus = eligibleForMetroCorridorBonus ? -0.25 : 0;
    const rankScore = distanceFromMidpointKm + metroBonus;

    const strategy: MidpointStrategy = isLongDistanceOrSatellite
      ? 'SELLER_CAMPUS_GATE'
      : eligibleForMetroCorridorBonus
        ? 'METRO_CORRIDOR_MIDPOINT'
        : 'INNER_CITY_MIDPOINT';

    return {
      landmark,
      strategy,
      distanceFromMidpointKm,
      distanceFromAKm,
      distanceFromBKm,
      rankScore,
    };
  });

  scored.sort((x, y) => x.rankScore - y.rankScore);

  return scored.slice(0, maxResults).map(({ rankScore: _r, ...rest }) => rest);
}
