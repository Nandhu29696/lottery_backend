import { ZodError } from 'zod';
import { AppError, notFound, serviceBusy, validationFailed } from '../common/errors.js';
import { InvalidMoneyError } from '../common/money.js';
import { uploadError } from '../common/uploads.js';
import { isProduction } from '../config/env.js';
import { isRetryableDbError } from '../db/transaction.js';
import { getContext } from '../logging/context.js';
import { logger } from '../logging/logger.js';
export { AppError } from '../common/errors.js';
/** DB problems that mean "temporarily unavailable", not "bug". */
const DB_UNAVAILABLE_CODES = new Set([
    'ECONNREFUSED',
    'ECONNRESET',
    'ETIMEDOUT',
    'PROTOCOL_CONNECTION_LOST',
    'ER_CON_COUNT_ERROR',
    'ER_TOO_MANY_USER_CONNECTIONS',
]);
/** Converts any thrown value into an AppError with the right HTTP status. */
export function toAppError(error) {
    if (error instanceof AppError)
        return error;
    if (error instanceof ZodError) {
        return validationFailed(error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })));
    }
    if (error instanceof InvalidMoneyError)
        return new AppError(400, 'INVALID_AMOUNT', error.message);
    const upload = uploadError(error);
    if (upload)
        return upload;
    const name = error?.name;
    const code = error?.code ?? '';
    const type = error?.type;
    if (type === 'entity.parse.failed')
        return new AppError(400, 'INVALID_JSON', error.message);
    if (type === 'entity.too.large')
        return new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
    // Pool exhausted (all connections busy) or DB briefly unreachable -> client may retry.
    if (name === 'KnexTimeoutError' || DB_UNAVAILABLE_CODES.has(code))
        return serviceBusy();
    // Lock conflict that survived all automatic retries.
    if (isRetryableDbError(error))
        return serviceBusy('Too many simultaneous updates, please retry', 1);
    return new AppError(500, 'INTERNAL_ERROR', error?.message ?? 'Unknown error');
}
export function notFoundHandler(req, _res, next) {
    next(notFound(`Route ${req.method} ${req.path} not found`));
}
export function errorHandler(error, req, res, _next) {
    const appError = toAppError(error);
    const { statusCode, code } = appError;
    if (statusCode === 500) {
        logger.error({ err: error, method: req.method, url: req.originalUrl }, 'unhandled request error');
    }
    else if (statusCode === 503) {
        logger.warn({ code, cause: error?.message, url: req.originalUrl }, 'request shed: service busy');
    }
    else {
        logger.debug({ code, message: appError.message, url: req.originalUrl }, 'request rejected');
    }
    if (res.headersSent)
        return;
    if (appError.retryAfterSeconds)
        res.setHeader('Retry-After', String(appError.retryAfterSeconds));
    res.status(statusCode).json({
        success: false,
        error: {
            code,
            message: statusCode === 500 && isProduction ? 'Something went wrong' : appError.message,
            ...(appError.details !== undefined ? { details: appError.details } : {}),
            requestId: getContext()?.requestId,
        },
    });
}
//# sourceMappingURL=error-handler.js.map