import { Router } from 'express';
import { z } from 'zod';
import { sendCreated, sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import { ErrorResponse, registry } from '../../docs/openapi.js';
import { authenticate, principalOf } from '../../middleware/auth.js';
import { loginAccountLimiter, loginLimiter, otpLimiter, refreshLimiter } from '../../middleware/rate-limit.js';
import { env } from '../../config/env.js';
import { loginStaff, maskMobile, requestCustomerOtp, resolvePrincipal, signupCustomer, verifyCustomerOtp, } from './auth.service.js';
import { revokeRefreshToken, rotateRefreshToken } from './tokens.service.js';
import { AppError } from '../../common/errors.js';
import { accessOf } from '../access/access.service.js';
import { staffUsersRepository } from '../../db/repositories/access.repository.js';
import { agentsRepository } from '../../db/repositories/identity.repository.js';
import { changeOwnPassword, newPasswordInput } from '../access/staff.service.js';
import { clearRefreshCookie, isCookieMode, panelIdleSeconds, readRefreshCookie, withSessionCookie, } from './session-cookie.js';
/** /api/v1/auth — token-based authentication (OTP is never returned to the client). */
// Indian mobile: 10 digits starting 6-9 (same rule as the Android apps, BR-01).
const mobile = z
    .string()
    .trim()
    .regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number')
    .openapi({ example: '9876543210' });
const signupBody = z
    .object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
    mobile,
    referralCode: z.string().trim().max(50).optional().nullable(),
})
    .openapi('CustomerSignupRequest');
const otpRequestBody = z.object({ mobile }).openapi('OtpRequest');
const otpVerifyBody = z
    .object({
    mobile,
    otp: z
        .string()
        .trim()
        .regex(/^\d{4,8}$/, 'OTP must be digits'),
    deviceId: z.string().trim().max(100).optional(),
})
    .openapi('OtpVerifyRequest');
const staffLoginBody = z
    .object({
    username: z.string().trim().min(1).max(255),
    password: z.string().min(1).max(255),
    deviceId: z.string().trim().max(100).optional(),
})
    .openapi('StaffLoginRequest');
const refreshBody = z.object({ refreshToken: z.string().min(20).max(200) }).openapi('RefreshRequest');
const passwordChangeBody = z
    .object({
    currentPassword: z.string().min(1).max(255),
    newPassword: newPasswordInput,
})
    .openapi('PasswordChangeRequest');
const roleRefSchema = z.object({ id: z.number(), key: z.string(), name: z.string() });
const staffIdentitySchema = z
    .object({
    type: z.enum(['admin', 'staff', 'agent']),
    id: z.number(),
    name: z.string(),
    role: z.string().openapi({ description: 'Coarse token role: super_admin, admin, staff or agent' }),
    roles: z.array(roleRefSchema).openapi({ description: 'Admin-panel roles (empty for agents)' }),
    permissions: z.array(z.string()).openapi({ description: 'What the caller may do; build menus from this list' }),
    mustChangePassword: z.boolean(),
})
    .openapi('StaffIdentity');
const otpSent = z
    .object({
    sentTo: z.string(),
    expiresInSeconds: z.number(),
    resendAfterSeconds: z.number(),
    code: z
        .string()
        .regex(/^\d{4,8}$/)
        .optional(),
})
    .openapi('OtpSent');
const tokenPair = z.object({
    accessToken: z.string(),
    refreshToken: z.string(),
    tokenType: z.literal('Bearer'),
    expiresIn: z.number(),
    refreshExpiresIn: z.number(),
});
const envelope = (data) => z.object({ success: z.literal(true), data });
const json = (schema) => ({ content: { 'application/json': { schema } } });
const errors = {
    401: { description: 'Not authenticated', ...json(ErrorResponse) },
    422: { description: 'Validation failed', ...json(ErrorResponse) },
    429: { description: 'Rate limited / cooldown', ...json(ErrorResponse) },
};
registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/customer/signup',
    tags: ['Auth'],
    summary: 'Register a customer and send a signup OTP',
    request: { body: json(signupBody) },
    responses: {
        201: { description: 'Registered, OTP sent', ...json(envelope(z.object({ userId: z.number(), otp: otpSent }))) },
        409: { description: 'Mobile number already exists', ...json(ErrorResponse) },
        ...errors,
    },
});
registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/customer/otp',
    tags: ['Auth'],
    summary: 'Send a login OTP to an existing customer',
    request: { body: json(otpRequestBody) },
    responses: {
        200: { description: 'OTP sent', ...json(envelope(otpSent)) },
        404: { description: 'User does not exist', ...json(ErrorResponse) },
        ...errors,
    },
});
registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/customer/otp/verify',
    tags: ['Auth'],
    summary: 'Verify the OTP and receive tokens',
    request: { body: json(otpVerifyBody) },
    responses: {
        200: {
            description: 'Logged in',
            ...json(envelope(tokenPair.extend({
                user: z.object({ id: z.number(), name: z.string(), mobile: z.string(), agentId: z.number().nullable() }),
            }))),
        },
        ...errors,
    },
});
registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/staff/login',
    tags: ['Auth'],
    summary: 'Admin, staff (manager / finance) or agent login with username and password',
    request: { body: json(staffLoginBody) },
    responses: {
        200: {
            description: 'Logged in',
            ...json(envelope(tokenPair.extend({ staff: staffIdentitySchema }))),
        },
        ...errors,
    },
});
registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/staff/password',
    tags: ['Auth'],
    summary: 'Change my own password (admin, staff or agent); ends my other sessions and returns new tokens',
    security: [{ bearerAuth: [] }],
    request: { body: json(passwordChangeBody) },
    responses: {
        200: { description: 'Password changed', ...json(envelope(tokenPair)) },
        403: { description: 'Customers have no password', ...json(ErrorResponse) },
        ...errors,
    },
});
registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/refresh',
    tags: ['Auth'],
    summary: 'Exchange a refresh token for a new token pair (rotation); web panel: header X-Session-Mode: cookie, token read from the HttpOnly cookie',
    request: { body: json(refreshBody) },
    responses: { 200: { description: 'New tokens', ...json(envelope(tokenPair)) }, ...errors },
});
registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/logout',
    tags: ['Auth'],
    summary: 'Revoke a refresh token',
    request: { body: json(refreshBody) },
    responses: { 204: { description: 'Logged out' } },
});
registry.registerPath({
    method: 'get',
    path: '/api/v1/auth/session',
    tags: ['Auth'],
    summary: 'Identity of the current access token (admin and staff: with roles and permissions)',
    security: [{ bearerAuth: [] }],
    responses: {
        200: {
            description: 'Current principal',
            ...json(envelope(z.object({
                type: z.string(),
                id: z.number(),
                role: z.string(),
                name: z.string().optional(),
                roles: z.array(roleRefSchema).optional(),
                permissions: z.array(z.string()).optional(),
                mustChangePassword: z.boolean().optional(),
            }))),
        },
        ...errors,
    },
});
export const authRouter = Router();
authRouter.post('/customer/signup', otpLimiter, async (req, res) => {
    const body = validate(signupBody, req.body);
    const { userId, otp } = await signupCustomer({
        name: body.name,
        mobile: body.mobile,
        referralCode: body.referralCode,
    });
    sendCreated(res, {
        userId,
        otp: {
            sentTo: maskMobile(body.mobile),
            expiresInSeconds: otp.expiresInSeconds,
            resendAfterSeconds: otp.resendAfterSeconds,
            ...(env.API_RETURN_OTP ? { code: otp.code } : {}),
        },
    });
});
authRouter.post('/customer/otp', otpLimiter, async (req, res) => {
    const body = validate(otpRequestBody, req.body);
    const { otp } = await requestCustomerOtp(body.mobile);
    sendOk(res, {
        sentTo: maskMobile(body.mobile),
        expiresInSeconds: otp.expiresInSeconds,
        resendAfterSeconds: otp.resendAfterSeconds,
        ...(env.API_RETURN_OTP ? { code: otp.code } : {}),
    });
});
authRouter.post('/customer/otp/verify', loginLimiter, async (req, res) => {
    const body = validate(otpVerifyBody, req.body);
    sendOk(res, await verifyCustomerOtp(body.mobile, body.otp, body.deviceId));
});
authRouter.post('/staff/login', loginLimiter, loginAccountLimiter, async (req, res) => {
    const body = validate(staffLoginBody, req.body);
    // web panel (X-Session-Mode: cookie): refresh token in an HttpOnly cookie, not in the body
    sendOk(res, withSessionCookie(req, res, await loginStaff(body.username, body.password, body.deviceId)));
});
authRouter.post('/refresh', refreshLimiter, async (req, res) => {
    if (isCookieMode(req)) {
        const token = readRefreshCookie(req);
        if (!token)
            throw new AppError(401, 'NO_SESSION', 'Not signed in');
        try {
            sendOk(res, withSessionCookie(req, res, await rotateRefreshToken(token, resolvePrincipal, panelIdleSeconds())));
        }
        catch (error) {
            clearRefreshCookie(req, res);
            throw error;
        }
        return;
    }
    const body = validate(refreshBody, req.body);
    sendOk(res, await rotateRefreshToken(body.refreshToken, resolvePrincipal));
});
authRouter.post('/logout', async (req, res) => {
    if (isCookieMode(req)) {
        const token = readRefreshCookie(req);
        if (token)
            await revokeRefreshToken(token);
        clearRefreshCookie(req, res);
        return void res.status(204).end();
    }
    const body = validate(refreshBody, req.body);
    await revokeRefreshToken(body.refreshToken);
    res.status(204).end();
});
authRouter.get('/session', authenticate, async (req, res) => {
    const principal = principalOf(req);
    if (principal.type === 'agent') {
        // the web panel shows the agent's name after a page reload
        const agent = await agentsRepository.findById(principal.id);
        if (agent?.status !== 'active')
            throw new AppError(401, 'ACCOUNT_INACTIVE', 'Account is not active');
        return sendOk(res, { ...principal, name: agent.name });
    }
    if (principal.type !== 'admin' && principal.type !== 'staff')
        return sendOk(res, principal);
    const access = await accessOf(principal);
    if (!access)
        throw new AppError(401, 'ACCOUNT_INACTIVE', 'Account is not active');
    const staff = principal.type === 'staff' ? await staffUsersRepository.findById(principal.id) : undefined;
    sendOk(res, {
        ...principal,
        name: access.name,
        roles: access.roles,
        permissions: access.permissions,
        mustChangePassword: Boolean(staff?.must_change_password),
    });
});
authRouter.post('/staff/password', loginLimiter, authenticate, async (req, res) => {
    const body = validate(passwordChangeBody, req.body);
    sendOk(res, withSessionCookie(req, res, await changeOwnPassword(principalOf(req), body.currentPassword, body.newPassword)));
});
//# sourceMappingURL=auth.routes.js.map