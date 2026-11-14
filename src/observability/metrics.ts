import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';
import { env } from '../config/env.js';

/**
 * Prometheus metrics (plan Phase 12 — observability).
 *
 * Every process keeps its own counters; each series carries an `instance` label
 * (PM2 NODE_APP_INSTANCE) so the processes of a cluster can be told apart. A
 * scrape of GET /metrics on the shared port reaches one process; for complete
 * numbers set METRICS_PORT so every process also serves its metrics on
 * 127.0.0.1:(METRICS_PORT + instance) and scrape those ports.
 */

export const registry = new Registry();
registry.setDefaultLabels({ app: env.APP_NAME, instance: process.env.NODE_APP_INSTANCE ?? '0' });
collectDefaultMetrics({ register: registry });

const durationBuckets = [0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 2, 5, 10];

export const metrics = {
  httpRequests: new Counter({
    name: 'chakra_http_requests_total',
    help: 'HTTP requests by route and status',
    labelNames: ['method', 'route', 'status'] as const,
    registers: [registry],
  }),
  httpDuration: new Histogram({
    name: 'chakra_http_request_duration_seconds',
    help: 'HTTP request duration by route',
    labelNames: ['method', 'route', 'status_class'] as const,
    buckets: durationBuckets,
    registers: [registry],
  }),
  purchases: new Counter({
    name: 'chakra_purchases_total',
    help: 'Ticket purchases by game and result (success or error code)',
    labelNames: ['game', 'surface', 'result'] as const,
    registers: [registry],
  }),
  settlementDuration: new Histogram({
    name: 'chakra_settlement_duration_seconds',
    help: 'Result declaration / correction / deletion including payouts',
    labelNames: ['game', 'action', 'result'] as const,
    buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60],
    registers: [registry],
  }),
  jobRuns: new Counter({
    name: 'chakra_job_runs_total',
    help: 'Scheduled job runs by job and status',
    labelNames: ['job', 'mode', 'status'] as const,
    registers: [registry],
  }),
  rateLimited: new Counter({
    name: 'chakra_rate_limited_total',
    help: 'Requests refused by a rate limiter',
    labelNames: ['limiter'] as const,
    registers: [registry],
  }),
  purchaseQueue: new Gauge({
    name: 'chakra_purchase_slots',
    help: 'Purchase transactions running and waiting for a write slot',
    labelNames: ['state'] as const,
    registers: [registry],
  }),
  dbPool: new Gauge({
    name: 'chakra_db_pool_connections',
    help: 'Database pool connections by state (used, free, pending acquires)',
    labelNames: ['state'] as const,
    registers: [registry],
  }),
};

/** The database pool is read when metrics are scraped (registered by db/knex.ts to avoid an import cycle). */
let poolReader: (() => { used: number; free: number; pending: number }) | undefined;
export function registerPoolReader(reader: typeof poolReader): void {
  poolReader = reader;
}

let queueReader: (() => { active: number; waiting: number }) | undefined;
export function registerPurchaseQueueReader(reader: typeof queueReader): void {
  queueReader = reader;
}

async function render(): Promise<string> {
  if (poolReader) {
    const pool = poolReader();
    metrics.dbPool.set({ state: 'used' }, pool.used);
    metrics.dbPool.set({ state: 'free' }, pool.free);
    metrics.dbPool.set({ state: 'pending' }, pool.pending);
  }
  if (queueReader) {
    const queue = queueReader();
    metrics.purchaseQueue.set({ state: 'active' }, queue.active);
    metrics.purchaseQueue.set({ state: 'waiting' }, queue.waiting);
  }
  return registry.metrics();
}

/**
 * Route template (not the raw URL) so ids do not create one series per request.
 * Express resets req.baseUrl once an async handler has left the router, so the
 * template is captured at the moment Express assigns req.route.
 */
function captureRoute(req: Request, res: Response): () => string | undefined {
  let route: unknown;
  let template: string | undefined;
  Object.defineProperty(req, 'route', {
    configurable: true,
    enumerable: true,
    get: () => route,
    set: (value: { path?: unknown } | undefined) => {
      route = value;
      if (value?.path !== undefined) {
        template = `${req.baseUrl}${String(value.path)}`;
        res.locals.routeTemplate = template; // also read by the API example recorder
      }
    },
  });
  return () => template;
}

/** No route matched (e.g. refused by a limiter first): the path with numbers replaced; 404s are pooled. */
const fallbackLabel = (req: Request, status: number) =>
  status === 404 ? 'unmatched' : (req.originalUrl.split('?')[0] ?? '').replace(/\/\d+(?=\/|$)/g, '/:id').slice(0, 120);

export const metricsMiddleware: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
  const started = process.hrtime.bigint();
  const matchedRoute = captureRoute(req, res);
  res.on('finish', () => {
    const seconds = Number(process.hrtime.bigint() - started) / 1e9;
    const route = matchedRoute() ?? fallbackLabel(req, res.statusCode);
    const status = String(res.statusCode);
    metrics.httpRequests.inc({ method: req.method, route, status });
    metrics.httpDuration.observe({ method: req.method, route, status_class: `${status[0]}xx` }, seconds);
  });
  next();
};

const isLoopback = (address: string | undefined) =>
  address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';

function allowed(req: Request): boolean {
  if (!env.METRICS_TOKEN) return isLoopback(req.socket.remoteAddress);
  const given = Buffer.from(req.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '');
  const expected = Buffer.from(env.METRICS_TOKEN);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** GET /metrics — token (METRICS_TOKEN) or, without a token, this machine only. */
export const metricsHandler: RequestHandler = async (req, res) => {
  if (!env.METRICS_ENABLED || !allowed(req)) {
    res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } });
    return;
  }
  res.type(registry.contentType).send(await render());
};

/** Times an async action into a histogram; the result label is 'ok' or the error code. */
export async function timed<T>(
  histogram: Histogram<'game' | 'action' | 'result'>,
  labels: { game: string; action: string },
  work: () => Promise<T>,
): Promise<T> {
  const end = histogram.startTimer(labels);
  try {
    const result = await work();
    end({ result: 'ok' });
    return result;
  } catch (error) {
    end({ result: (error as { code?: string }).code ?? 'error' });
    throw error;
  }
}
