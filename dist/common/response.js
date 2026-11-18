/**
 * /api/v1 envelope:
 *   { "success": true, "data": ..., "meta": { ... } }
 * Errors are produced by the error handler:
 *   { "success": false, "error": { "code", "message", "details?", "requestId" } }
 */
export function sendOk(res, data, meta, status = 200) {
    res.status(status).json(meta ? { success: true, data, meta } : { success: true, data });
}
export function sendCreated(res, data) {
    sendOk(res, data, undefined, 201);
}
/**
 * Legacy (PHP-compatible) responses: the body is written exactly as given —
 * same keys, key order, value types and HTTP 200 — because the installed
 * Android apps parse these shapes literally.
 */
export function sendLegacy(res, body) {
    res.status(200).type('application/json').send(JSON.stringify(body));
}
//# sourceMappingURL=response.js.map