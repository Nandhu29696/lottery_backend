import { forbidden, unauthorized } from '../common/errors.js';
import { setActor } from '../logging/context.js';
import { verifyAccessToken } from '../modules/auth/tokens.service.js';
function bearerToken(req) {
    const header = req.get('authorization');
    if (!header)
        return undefined;
    const [scheme, token] = header.split(' ');
    return scheme?.toLowerCase() === 'bearer' && token ? token : undefined;
}
/** Requires a valid access token; attaches `req.principal` and tags all logs with the caller. */
export const authenticate = async (req, _res, next) => {
    const token = bearerToken(req);
    if (!token)
        return next(unauthorized());
    try {
        req.principal = await verifyAccessToken(token);
        setActor(req.principal.type, req.principal.id);
        next();
    }
    catch (error) {
        next(error);
    }
};
/** Allows the request only for the given roles (use after `authenticate`). */
export function requireRole(...roles) {
    return (req, _res, next) => {
        if (!req.principal)
            return next(unauthorized());
        if (!roles.includes(req.principal.role))
            return next(forbidden('You do not have access to this resource'));
        next();
    };
}
/** Returns the authenticated principal or throws (for use inside handlers). */
export function principalOf(req) {
    if (!req.principal)
        throw unauthorized();
    return req.principal;
}
//# sourceMappingURL=auth.js.map