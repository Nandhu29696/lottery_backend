import path from 'node:path';
import cors from 'cors';
import express, {} from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { pingDatabase } from './db/knex.js';
import { buildOpenApiDocument } from './docs/openapi.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { globalLimiter } from './middleware/rate-limit.js';
import { apiRecorder } from './observability/api-recorder.js';
import { metricsHandler, metricsMiddleware } from './observability/metrics.js';
import { requestContext, requestLogger } from './middleware/request-logger.js';
import { createLegacyRouter, createV1Router } from './routes.js';
import { mountAdminUi } from './admin-ui.js';
import { legacyShopRouter } from './legacy/shop/shop.legacy.js';
export function createApp() {
    const app = express();
    app.disable('x-powered-by');
    app.set('trust proxy', env.TRUST_PROXY);
    // Order matters: context first so every later log line carries the request id.
    app.use(requestContext);
    app.use(requestLogger);
    app.use(metricsMiddleware);
    // Documentation runs only (npm run docs:api): records real examples. Never set in production.
    if (process.env.API_EXAMPLES_FILE)
        app.use(apiRecorder(process.env.API_EXAMPLES_FILE));
    app.use(helmet({ contentSecurityPolicy: false }));
    app.use(cors({
        // Mobile apps send no Origin header and are always allowed; browsers only from CORS_ORIGINS.
        origin: (origin, callback) => callback(null, !origin || env.CORS_ORIGINS.includes(origin)),
        exposedHeaders: ['X-Request-Id', 'Retry-After'],
    }));
    app.use(globalLimiter);
    app.use(express.json({ limit: env.JSON_BODY_LIMIT }));
    app.use(express.urlencoded({ extended: true, limit: env.JSON_BODY_LIMIT }));
    app.get('/health', (_req, res) => {
        res.json({ status: 'ok', uptimeSeconds: Math.round(process.uptime()) });
    });
    app.get('/ready', async (_req, res) => {
        const database = await pingDatabase();
        res.status(database.ok ? 200 : 503).json({ status: database.ok ? 'ready' : 'not_ready', database });
    });
    app.get('/metrics', metricsHandler);
    if (env.API_DOCS_ENABLED) {
        const document = buildOpenApiDocument();
        app.get('/docs/openapi.json', (_req, res) => {
            res.json(document);
        });
        app.use('/docs', swaggerUi.serve, swaggerUi.setup(document));
    }
    // Public upload folders (same URLs as PHP /uploads/...). Payment proofs are NOT public:
    // admins fetch them through /api/v1/admin/deposits/{id}/proof.
    for (const folder of [env.UPLOAD_DIR_USERS, env.UPLOAD_DIR_QR, env.UPLOAD_DIR_BANNERS]) {
        app.use(`/uploads/${folder}`, express.static(path.resolve(env.UPLOAD_ROOT, folder), {
            dotfiles: 'deny',
            index: false,
            fallthrough: true,
            // Uploaded files are data, never pages: no script can run even if an HTML/SVG file got in.
            setHeaders: (res) => {
                res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
                res.setHeader('X-Content-Type-Options', 'nosniff');
                // public images (profile pictures, QR codes, banners) may be shown by pages of another origin
                res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
            },
        }));
    }
    app.use(env.API_V1_PREFIX, createV1Router());
    if (env.LEGACY_ROUTES_ENABLED)
        app.use(env.LEGACY_PREFIX, createLegacyRouter());
    if (env.SHOP_LEGACY_ROUTES_ENABLED)
        app.use(env.SHOP_LEGACY_PREFIX, legacyShopRouter);
    // Admin / agent web panel at / (after every API route, so it never shadows one)
    mountAdminUi(app);
    app.use(notFoundHandler);
    app.use(errorHandler);
    return app;
}
//# sourceMappingURL=app.js.map