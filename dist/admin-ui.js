import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import express, {} from 'express';
import { env } from './config/env.js';
import { logger } from './logging/logger.js';
/**
 * Serves the admin / agent web panel (backend-node/admin-ui, ADMIN_PANEL_PLAN.md A3)
 * at the default URL. Mounted AFTER the API, docs, uploads and health routes, so it
 * never answers for them: only built files and, for any other browser page request,
 * index.html (the panel's own router then shows the page; refresh works anywhere).
 */
/** Paths that always belong to the server, never to the panel. */
function reservedPrefixes() {
    const legacyRoot = `/${env.LEGACY_PREFIX.split('/').filter(Boolean)[0] ?? 'chakra'}`;
    return [env.API_V1_PREFIX, '/api', legacyRoot, '/docs', '/uploads', '/health', '/ready', '/metrics'];
}
/**
 * The panel loads only its own files and talks only to this server. Ant Design
 * injects its styles at run time, hence 'unsafe-inline' for styles only — no
 * inline script is allowed. frame-ancestors 'none' stops click-jacking.
 */
/** Uploaded images (QR codes, banners) may be served from another host (UPLOAD_PUBLIC_BASE_URL). */
function uploadOrigin() {
    try {
        return new URL(env.UPLOAD_PUBLIC_BASE_URL).origin;
    }
    catch {
        return '';
    }
}
export const ADMIN_UI_CSP = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${[uploadOrigin(), ...env.ADMIN_UI_IMAGE_ORIGINS].join(' ')}`.trim(),
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
].join('; ');
function securityHeaders(res) {
    res.setHeader('Content-Security-Policy', ADMIN_UI_CSP);
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
}
/**
 * Browsers ask for HTML first; API clients and tools (no Accept header, or JSON first)
 * keep getting the normal JSON 404 for unknown paths.
 */
const wantsPage = (req) => req.accepts(['json', 'html']) === 'html';
/** Registers the panel when it is enabled and built; returns whether it was mounted. */
export function mountAdminUi(app) {
    if (!env.ADMIN_UI_ENABLED)
        return false;
    const dir = path.resolve(env.ADMIN_UI_DIR);
    const indexFile = path.join(dir, 'index.html');
    if (!existsSync(indexFile)) {
        logger.info({ dir }, 'admin panel not built (npm run build:admin) — / is not served');
        return false;
    }
    const assetsDir = path.join(dir, 'assets');
    // The page and the list of compressed files are read again when index.html changes:
    // a panel rebuild while the server runs gives new file names, and an old page would
    // ask for files that no longer exist (CSS 404 / wrong MIME type in the browser).
    // While a rebuild has removed index.html for a moment, the last good copy is kept.
    let built = { mtime: -1, indexHtml: '', compressed: new Set() };
    const current = () => {
        try {
            const mtime = statSync(indexFile).mtimeMs;
            if (mtime !== built.mtime) {
                built = {
                    mtime,
                    // Settings the page needs, put into a <meta> tag (no inline script under the CSP).
                    indexHtml: readFileSync(indexFile, 'utf8').replace('__CHAKRA_IDLE_MINUTES__', String(env.ADMIN_UI_IDLE_MINUTES)),
                    // Compressed copies written by the panel build (.br / .gz next to each hashed file).
                    // Only names found here are served this way — never a path from the request.
                    compressed: new Set(existsSync(assetsDir) ? readdirSync(assetsDir) : []),
                };
            }
        }
        catch (error) {
            if (built.mtime < 0)
                throw error;
        }
        return built;
    };
    current();
    const reserved = reservedPrefixes();
    const isReserved = (p) => reserved.some((r) => p === r || p.startsWith(`${r}/`));
    app.get(/^\/assets\/[\w.-]+\.(?:js|css)$/, (req, res, next) => {
        const name = path.basename(req.path);
        const { compressed } = current();
        const encoding = ['br', 'gzip'].find((e) => compressed.has(`${name}.${e === 'br' ? 'br' : 'gz'}`) && req.acceptsEncodings(e) === e);
        if (!encoding)
            return next();
        securityHeaders(res);
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Encoding', encoding);
        res.type(path.extname(name));
        res.sendFile(path.join(assetsDir, `${name}.${encoding === 'br' ? 'br' : 'gz'}`), (error) => {
            if (!error)
                return;
            // the panel was rebuilt while the server ran: the old file is gone → normal 404, not 500
            if (error.code === 'ENOENT' && !res.headersSent) {
                for (const header of ['Content-Encoding', 'Cache-Control', 'Vary', 'Content-Type'])
                    res.removeHeader(header);
                return next();
            }
            next(error);
        });
    });
    app.use(express.static(dir, {
        index: false,
        dotfiles: 'deny',
        fallthrough: true,
        setHeaders: (res, filePath) => {
            securityHeaders(res);
            // Vite names built files by content hash: safe to cache for a year.
            const hashed = filePath.includes(`${path.sep}assets${path.sep}`);
            res.setHeader('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache');
        },
    }));
    app.use((req, res, next) => {
        if ((req.method !== 'GET' && req.method !== 'HEAD') || isReserved(req.path) || !wantsPage(req)) {
            return next();
        }
        securityHeaders(res);
        res.setHeader('Cache-Control', 'no-cache');
        res.type('html').send(current().indexHtml);
    });
    logger.info({ dir }, 'admin panel served at /');
    return true;
}
//# sourceMappingURL=admin-ui.js.map