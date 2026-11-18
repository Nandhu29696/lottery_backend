import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { getContext, runWithContext } from '../logging/context.js';
import { loggers } from '../logging/logger.js';
import { redactAndTruncate } from '../logging/redact.js';
const REQUEST_ID_HEADER = 'x-request-id';
const LOGGED_HEADERS = ['user-agent', 'content-type', 'content-length', 'referer', 'x-forwarded-for'];
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/;
/**
 * Opens a request context (request id, ip, caller) for everything that runs
 * while the request is handled, and echoes the id back in `X-Request-Id`.
 * Must be the first middleware.
 */
export function requestContext(req, res, next) {
    const incoming = req.get(REQUEST_ID_HEADER);
    const requestId = incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.setHeader('X-Request-Id', requestId);
    runWithContext({ requestId, method: req.method, path: req.path, ip: req.ip }, next);
}
function pickHeaders(req) {
    const headers = {};
    for (const name of LOGGED_HEADERS) {
        const value = req.get(name);
        if (value)
            headers[name] = value;
    }
    return headers;
}
function describeFiles(req) {
    const files = req.files ?? req.file;
    if (!files)
        return undefined;
    const list = Array.isArray(files) ? files : Object.values(files).flat();
    return (list.length ? list : [files]).map((file) => {
        const f = file;
        return { field: f.fieldname, name: f.originalname, type: f.mimetype, size: f.size };
    });
}
function parseBody(body) {
    if (Buffer.isBuffer(body))
        body = body.toString('utf8');
    if (typeof body !== 'string')
        return body;
    try {
        return JSON.parse(body);
    }
    catch {
        return body;
    }
}
/** Logs one line per request to the `http` channel when the response finishes. */
export function requestLogger(req, res, next) {
    if (!env.LOG_HTTP_ENABLED || env.LOG_HTTP_IGNORE_PATHS.includes(req.path)) {
        next();
        return;
    }
    const startedAt = process.hrtime.bigint();
    let responseBody;
    if (env.LOG_HTTP_RESPONSE_BODY) {
        const originalSend = res.send.bind(res);
        res.send = (body) => {
            responseBody = body;
            return originalSend(body);
        };
    }
    let logged = false;
    const write = (aborted) => {
        if (logged)
            return;
        logged = true;
        const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
        const status = res.statusCode;
        const context = getContext();
        const entry = {
            req: {
                method: req.method,
                url: req.originalUrl,
                route: req.route?.path,
                ip: req.ip,
                headers: pickHeaders(req),
                query: Object.keys(req.query ?? {}).length
                    ? redactAndTruncate(req.query, env.LOG_HTTP_BODY_MAX_CHARS)
                    : undefined,
                body: env.LOG_HTTP_BODY && req.body && Object.keys(req.body).length
                    ? redactAndTruncate(req.body, env.LOG_HTTP_BODY_MAX_CHARS)
                    : undefined,
                files: describeFiles(req),
            },
            res: {
                statusCode: status,
                contentLength: res.get('content-length'),
                body: env.LOG_HTTP_RESPONSE_BODY && responseBody !== undefined
                    ? redactAndTruncate(parseBody(responseBody), env.LOG_HTTP_BODY_MAX_CHARS)
                    : undefined,
            },
            durationMs: Math.round(durationMs * 100) / 100,
            actor: context?.actorType ? { type: context.actorType, id: context.actorId } : undefined,
        };
        const message = `${req.method} ${req.originalUrl} ${aborted ? 'aborted' : status} ${entry.durationMs}ms`;
        if (aborted)
            loggers.http.warn({ ...entry, aborted: true }, message);
        else if (status >= 500)
            loggers.http.error(entry, message);
        else if (status >= 400)
            loggers.http.warn(entry, message);
        else
            loggers.http.info(entry, message);
    };
    res.on('finish', () => write(false));
    res.on('close', () => write(!res.writableFinished));
    next();
}
//# sourceMappingURL=request-logger.js.map