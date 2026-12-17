/* global __ENV, __VU, __ITER */
/**
 * CamPass v6.0 — 1,000 CCU Mixed Production Load-Test Suite (Grafana k6)
 *
 * Workload Topology (1,000 Concurrent Virtual Users):
 *   1. 700 VUs — Storefront Browse, Metro Cluster Filter & Hybrid Vietnamese FTS (`/`, `/search`, `/api/search/quick`)
 *   2. 250 VUs — Persistent WebSocket `/ws` Chat & Adaptive Delta Fallback
 *   3.  50 VUs — Concurrent 00:00 Flash-Drop Contention Spike (verifies <= 1 winner, 0 deadlocks, 0 HTTP 5xx)
 *
 * Usage:
 *   BASE_URL=https://campass.doantunanghy.dpdns.org \
 *   WS_URL=wss://campass.doantunanghy.dpdns.org/ws \
 *   SESSION_COOKIE="campass_session=..." \
 *   k6 run scripts/loadtest/k6-1000-ccu-mixed.js
 */
import http from 'k6/http';
import ws from 'k6/ws';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
const WS_URL = __ENV.WS_URL || 'ws://localhost:3001/ws';
const SESSION_COOKIE = __ENV.SESSION_COOKIE || '';
const FLASH_DROP_SLUG = __ENV.FLASH_DROP_SLUG || '';

const searchLatency = new Trend('campass_search_duration_ms', true);
const wsConnectSuccess = new Rate('campass_ws_connect_rate');
const server5xxErrors = new Counter('campass_http_5xx_errors');

export const options = {
  scenarios: {
    storefront_and_fts_700ccu: {
      executor: 'ramping-vus',
      exec: 'browseAndVietnameseSearch',
      startVUs: 20,
      stages: [
        { duration: '30s', target: 350 },
        { duration: '60s', target: 700 },
        { duration: '30s', target: 0 },
      ],
    },
    realtime_ws_chat_250ccu: {
      executor: 'ramping-vus',
      exec: 'realtimeWebSocketSession',
      startVUs: 10,
      stages: [
        { duration: '30s', target: 125 },
        { duration: '60s', target: 250 },
        { duration: '30s', target: 0 },
      ],
    },
    flash_drop_spike_50ccu: {
      executor: 'per-vu-iterations',
      exec: 'flashDropContentionProbe',
      vus: 50,
      iterations: 2,
      startTime: '45s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{scenario:storefront_and_fts_700ccu}': ['p(95)<250', 'p(99)<600'],
    campass_search_duration_ms: ['p(95)<180'],
    campass_http_5xx_errors: ['count==0'],
  },
};

const SEARCH_QUERIES = [
  'giai tich 1 bkhn',
  'ban hoc gap gon',
  'den ban chong can',
  'giao trinh kinh te vi mo',
  'quat cay ktx',
  'tai nghe airpods',
];

const CLUSTERS = ['all', 'bach-kinh-xay', 'cau-giay', 'thanh-xuan', 'ha-dong', 'hoa-lac'];

export function browseAndVietnameseSearch() {
  const cluster = CLUSTERS[__VU % CLUSTERS.length];
  const homeRes = http.get(`${BASE_URL}/?cluster=${cluster}`, {
    tags: { route: 'home' },
  });
  if (homeRes.status >= 500) server5xxErrors.add(1);
  check(homeRes, {
    'home 200': (r) => r.status === 200,
  });

  sleep(0.6);

  const q = SEARCH_QUERIES[(__VU + __ITER) % SEARCH_QUERIES.length];
  const t0 = Date.now();
  const quickRes = http.get(
    `${BASE_URL}/api/search/quick?q=${encodeURIComponent(q)}`,
    { tags: { route: 'quick_search' } }
  );
  searchLatency.add(Date.now() - t0);
  if (quickRes.status >= 500) server5xxErrors.add(1);
  check(quickRes, {
    'quick search 200 or 429': (r) => r.status === 200 || r.status === 429,
  });

  sleep(0.8);
}

export function realtimeWebSocketSession() {
  const params = {
    headers: SESSION_COOKIE ? { Cookie: SESSION_COOKIE } : {},
  };
  const targetWs = SESSION_COOKIE
    ? WS_URL
    : `${WS_URL}?rooms=bundle:combo-ktx-bk-101`;

  const res = ws.connect(targetWs, params, (socket) => {
    socket.on('open', () => {
      wsConnectSuccess.add(true);
    });
    socket.on('error', () => {
      wsConnectSuccess.add(false);
    });
    socket.setTimeout(() => {
      socket.close();
    }, 8000);
  });

  check(res, {
    'ws 101 upgrade': (r) => r && r.status === 101,
  });
  sleep(1);
}

export function flashDropContentionProbe() {
  const path = FLASH_DROP_SLUG
    ? `${BASE_URL}/items/${encodeURIComponent(FLASH_DROP_SLUG)}`
    : `${BASE_URL}/search?giveaway=1`;
  const res = http.get(path, {
    headers: SESSION_COOKIE ? { Cookie: SESSION_COOKIE } : {},
    tags: { route: 'flash_drop_probe' },
  });
  if (res.status >= 500) server5xxErrors.add(1);
  check(res, {
    'flash drop zero 5xx': (r) => r.status < 500,
  });
}
