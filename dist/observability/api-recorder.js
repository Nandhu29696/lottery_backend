import { appendFileSync } from 'node:fs';
/**
 * Development-only recorder of real request/response pairs, used to build the
 * API reference and the Postman collection from the test suite
 * (`npm run docs:api`). Active ONLY when the environment variable
 * API_EXAMPLES_FILE is set; it is never set in production.
 *
 * One JSON line per request: route template, method, URL, selected headers,
 * request body / uploaded file names, status, response type and body.
 */
const KEEP_HEADERS = ['content-type', 'idempotency-key', 'authorization'];
const MAX_BODY_CHARS = 20_000;
export function apiRecorder(file) {
    return (req, res, next) => {
        let body;
        const send = res.send.bind(res);
        res.send = (payload) => {
            body = payload;
            return send(payload);
        };
        res.on('finish', () => {
            try {
                const contentType = String(res.getHeader('content-type') ?? '');
                let response = undefined;
                if (typeof body === 'string' || Buffer.isBuffer(body)) {
                    const text = String(body).slice(0, MAX_BODY_CHARS);
                    if (contentType.includes('json')) {
                        try {
                            response = JSON.parse(text);
                        }
                        catch {
                            response = text;
                        }
                    }
                    else if (contentType.startsWith('text/')) {
                        response = text.slice(0, 2000);
                    }
                }
                const headers = Object.fromEntries(KEEP_HEADERS.filter((h) => req.get(h)).map((h) => [h, h === 'authorization' ? 'Bearer <token>' : req.get(h)]));
                const files = [...(req.file ? [req.file] : []), ...(Array.isArray(req.files) ? req.files : [])].map((f) => ({
                    field: f.fieldname,
                    name: f.originalname,
                    type: f.mimetype,
                }));
                appendFileSync(file, `${JSON.stringify({
                    route: res.locals.routeTemplate ?? null,
                    method: req.method,
                    url: req.originalUrl,
                    headers,
                    body: req.body && Object.keys(req.body).length ? req.body : undefined,
                    files: files.length ? files : undefined,
                    status: res.statusCode,
                    contentType,
                    response,
                })}\n`);
            }
            catch {
                // recording must never affect a request
            }
        });
        next();
    };
}
//# sourceMappingURL=api-recorder.js.map