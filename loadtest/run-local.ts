/**
 * Small load generator (no k6 needed) for a quick check on one machine.
 * The full 3000-user test is loadtest/k6/lottery.js, run from a separate machine.
 *
 *   npx tsx loadtest/run-local.ts --base http://127.0.0.1:4100 --vus 500 --seconds 60 --mix home|rush
 *
 * home: the app's home-screen and history reads (+5 % purchases), think time 1–3 s
 * rush: everybody buying in the last minutes before a draw closes, think time 0.2–0.6 s
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = new Map(process.argv.slice(2).map((a, i, all) => [a, all[i + 1]] as const));
const base = args.get('--base') ?? 'http://127.0.0.1:4100';
const vus = Number(args.get('--vus') ?? 300);
const seconds = Number(args.get('--seconds') ?? 60);
const mix = (args.get('--mix') ?? 'home') as 'home' | 'rush';
const here = path.dirname(fileURLToPath(import.meta.url));
const state = JSON.parse(readFileSync(path.join(here, '.state.json'), 'utf8')) as { drawId: number; tokens: string[] };

type Action = { name: string; weight: number; run: (token: string) => Promise<Response> };
const get = (url: string) => (token: string) =>
  fetch(`${base}${url}`, { headers: { authorization: `Bearer ${token}` } });
const buy = (token: string) =>
  fetch(`${base}/api/v1/orders/digits`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify({
      drawId: state.drawId,
      lines: [
        {
          type: '1D',
          position: 'A',
          number: String(Math.floor(Math.random() * 10)),
          count: 1 + Math.floor(Math.random() * 3),
        },
        { type: '2D', position: 'AB', number: String(Math.floor(Math.random() * 100)).padStart(2, '0'), count: 1 },
      ],
    }),
  });

const ACTIONS: Record<typeof mix, Action[]> = {
  home: [
    { name: 'digit-games', weight: 30, run: get('/api/v1/digit-games') },
    { name: 'kubera-active', weight: 15, run: get('/api/v1/kubera-games/active') },
    { name: 'banners', weight: 10, run: get('/api/v1/banners') },
    { name: 'me', weight: 15, run: get('/api/v1/me') },
    { name: 'my-tickets', weight: 10, run: get('/api/v1/me/tickets/digits') },
    { name: 'notifications', weight: 10, run: get('/api/v1/me/notifications/unread-count') },
    { name: 'results', weight: 5, run: get(`/api/v1/results/digits?date=${new Date().toISOString().slice(0, 10)}`) },
    { name: 'purchase', weight: 5, run: buy },
  ],
  rush: [
    { name: 'purchase', weight: 70, run: buy },
    { name: 'digit-games', weight: 20, run: get('/api/v1/digit-games') },
    { name: 'me', weight: 10, run: get('/api/v1/me') },
  ],
};
const think = mix === 'home' ? [1000, 3000] : [200, 600];
const actions = ACTIONS[mix];
const totalWeight = actions.reduce((n, a) => n + a.weight, 0);
const pick = () => {
  let r = Math.random() * totalWeight;
  for (const a of actions) if ((r -= a.weight) < 0) return a;
  return actions[0]!;
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const stats = new Map<string, { latencies: number[]; statuses: Map<number, number> }>();
let networkErrors = 0;
const deadline = Date.now() + seconds * 1000;

async function vu(index: number) {
  const token = state.tokens[index % state.tokens.length]!;
  await sleep(Math.random() * Math.min(5000, seconds * 200)); // ramp up
  while (Date.now() < deadline) {
    const action = pick();
    const started = performance.now();
    try {
      const res = await action.run(token);
      await res.arrayBuffer();
      const entry = stats.get(action.name) ?? { latencies: [] as number[], statuses: new Map<number, number>() };
      entry.latencies.push(performance.now() - started);
      entry.statuses.set(res.status, (entry.statuses.get(res.status) ?? 0) + 1);
      stats.set(action.name, entry);
    } catch {
      networkErrors++;
    }
    await sleep(think[0]! + Math.random() * (think[1]! - think[0]!));
  }
}

const pct = (sorted: number[], p: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;
console.log(`load: ${vus} virtual users, ${seconds}s, mix=${mix}, target ${base}`);
const started = Date.now();
await Promise.all(Array.from({ length: vus }, (_, i) => vu(i)));
const elapsed = (Date.now() - started) / 1000;

let requests = 0;
const rows = [...stats.entries()].map(([name, { latencies, statuses }]) => {
  const sorted = [...latencies].sort((a, b) => a - b);
  requests += sorted.length;
  return {
    action: name,
    requests: sorted.length,
    p50: Math.round(pct(sorted, 50)),
    p95: Math.round(pct(sorted, 95)),
    p99: Math.round(pct(sorted, 99)),
    max: Math.round(sorted.at(-1) ?? 0),
    statuses: Object.fromEntries(statuses),
  };
});
console.table(rows);
console.log(JSON.stringify({ requests, rps: Math.round(requests / elapsed), networkErrors, seconds: elapsed }));
