import { sendLegacy } from '../common/response.js';
import { toAppError } from '../middleware/error-handler.js';
const DEFAULT_FAILURE = (message) => ({ status: '0', message });
export function legacyFailureShape(shape) {
    return (_req, res, next) => {
        res.locals.legacyFailure = shape;
        next();
    };
}
export function legacyErrorHandler(error, _req, res, next) {
    const appError = toAppError(error);
    if (appError.statusCode >= 500 || res.headersSent) {
        next(error);
        return;
    }
    const shape = res.locals.legacyFailure ?? DEFAULT_FAILURE;
    sendLegacy(res, shape(appError.message));
}
//# sourceMappingURL=legacy-errors.js.map