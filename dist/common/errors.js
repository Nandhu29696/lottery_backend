/** Error with an HTTP status and a stable machine-readable code. */
export class AppError extends Error {
    statusCode;
    code;
    details;
    retryAfterSeconds;
    constructor(statusCode, code, message, details, 
    /** Seconds the client should wait before retrying (sent as Retry-After). */
    retryAfterSeconds) {
        super(message);
        this.statusCode = statusCode;
        this.code = code;
        this.details = details;
        this.retryAfterSeconds = retryAfterSeconds;
        this.name = 'AppError';
    }
}
export const badRequest = (message, details) => new AppError(400, 'BAD_REQUEST', message, details);
export const validationFailed = (details) => new AppError(422, 'VALIDATION_FAILED', 'Request validation failed', details);
export const unauthorized = (message = 'Authentication required') => new AppError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'Not allowed') => new AppError(403, 'FORBIDDEN', message);
export const notFound = (message = 'Not found') => new AppError(404, 'NOT_FOUND', message);
export const conflict = (code, message, details) => new AppError(409, code, message, details);
export const serviceBusy = (message = 'Server is busy, please retry', retryAfterSeconds = 1) => new AppError(503, 'SERVICE_BUSY', message, undefined, retryAfterSeconds);
//# sourceMappingURL=errors.js.map