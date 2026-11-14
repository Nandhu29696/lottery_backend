/**
 * k6 load test (plan PERF-16): 3000 customers — home-screen burst, then a purchase
 * rush in the last minutes before a draw closes.
 *
 * Run from a machine OTHER than the API server, against a staging copy (never production data):
 *   npx tsx loadtest/seed.ts --users 3000            # writes loadtest/k6/tokens.json
 *   k6 run -e BASE_URL=https://staging.example.com loadtest/k6/lottery.js
 *   npx tsx loadtest/verify.ts && npx tsx loadtest/cleanup.ts
 *
 * One k6 machine is ONE client IP: raise RATE_LIMIT_GLOBAL_MAX on the server for the test
 * (real traffic comes from 3000 different phones), and keep TRUST_PROXY right behind nginx.
 * Access tokens from seed.ts last JWT_ACCESS_EXPIRES_IN (15 min): seed right before the run.
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { SharedArray } from 'k6/data';
import { uuidv4 } from 'https://jslib.k6.io/k6-utils/1.4.0/index.js';

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:4000';
const data = new SharedArray('seed', () => {
  const seed = JSON.parse(open('./tokens.json'));
  return seed.tokens.map((token) => ({ token, drawId: seed.drawId }));
});

export const options = {
  scenarios: {
    // 3000 users open the app over 3 minutes and browse for 5 minutes
    home: {
      executor: 'ramping-vus',
      exec: 'home',
      startVUs: 0,
      stages: [
        { duration: '3m', target: 3000 },
        { duration: '5m', target: 3000 },
        { duration: '1m', target: 0 },
      ],
      gracefulRampDown: '30s',
    },
    // purchase rush: 2 minutes before the draw closes, 150 purchases per second
    rush: {
      executor: 'constant-arrival-rate',
      exec: 'rush',
      startTime: '6m',
      duration: '2m',
      rate: 150,
      timeUnit: '1s',
      preAllocatedVUs: 500,
      maxVUs: 2000,
    },
  },
  thresholds: {
    // only deliberate refusals (429 limits, 503 busy) may fail — counted separately
    'checks{kind:read}': ['rate>0.99'],
    'checks{kind:purchase}': ['rate>0.99'],
    'http_req_duration{kind:read}': ['p(95)<200'],
    'http_req_duration{kind:purchase}': ['p(95)<300'],
  },
};

const user = () => data[(__VU - 1) % data.length];
const auth = (token) => ({ headers: { Authorization: `Bearer ${token}` } });
const ok = (res) => res.status === 200 || res.status === 201;

function read(path, token) {
  const res = http.get(`${BASE}${path}`, { ...auth(token), tags: { kind: 'read', name: path } });
  check(res, { 'read ok': ok }, { kind: 'read' });
}

function purchase(u) {
  const body = JSON.stringify({
    drawId: u.drawId,
    lines: [{ type: '1D', position: 'A', number: String(Math.floor(Math.random() * 10)), count: 1 }],
  });
  const res = http.post(`${BASE}/api/v1/orders/digits`, body, {
    headers: { ...auth(u.token).headers, 'Content-Type': 'application/json', 'Idempotency-Key': uuidv4() },
    tags: { kind: 'purchase', name: 'POST /orders/digits' },
  });
  check(res, { 'purchase ok': (r) => r.status === 201 }, { kind: 'purchase' });
}

export function home() {
  const u = user();
  read('/api/v1/banners', u.token);
  read('/api/v1/digit-games', u.token);
  read('/api/v1/kubera-games/active', u.token);
  read('/api/v1/me', u.token);
  sleep(2 + Math.random() * 4);
  read('/api/v1/me/tickets/digits', u.token);
  read('/api/v1/me/notifications/unread-count', u.token);
  if (Math.random() < 0.1) purchase(u);
  sleep(3 + Math.random() * 5);
}

export function rush() {
  purchase(user());
}
