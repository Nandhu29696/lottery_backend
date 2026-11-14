import { Router } from 'express';
import { z } from 'zod';
import { sendCreated, sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import { ErrorResponse, registry } from '../../docs/openapi.js';
import { authenticate, principalOf } from '../../middleware/auth.js';
import { loginLimiter, otpLimiter } from '../../middleware/rate-limit.js';
import {
  loginStaff,
  maskMobile,
  requestCustomerOtp,
  resolvePrincipal,
  signupCustomer,
  verifyCustomerOtp,
} from './auth.service.js';
import { revokeRefreshToken, rotateRefreshToken } from './tokens.service.js';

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

const otpSent = z
  .object({ sentTo: z.string(), expiresInSeconds: z.number(), resendAfterSeconds: z.number() })
  .openapi('OtpSent');

const tokenPair = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  tokenType: z.literal('Bearer'),
  expiresIn: z.number(),
  refreshExpiresIn: z.number(),
});

const envelope = <T extends z.ZodType>(data: T) => z.object({ success: z.literal(true), data });
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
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
      ...json(
        envelope(
          tokenPair.extend({
            user: z.object({ id: z.number(), name: z.string(), mobile: z.string(), agentId: z.number().nullable() }),
          }),
        ),
      ),
    },
    ...errors,
  },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/staff/login',
  tags: ['Auth'],
  summary: 'Admin or agent login with username and password',
  request: { body: json(staffLoginBody) },
  responses: {
    200: {
      description: 'Logged in',
      ...json(
        envelope(
          tokenPair.extend({
            staff: z.object({ type: z.enum(['admin', 'agent']), id: z.number(), name: z.string(), role: z.string() }),
          }),
        ),
      ),
    },
    ...errors,
  },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/refresh',
  tags: ['Auth'],
  summary: 'Exchange a refresh token for a new token pair (rotation)',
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
  summary: 'Identity of the current access token',
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Current principal',
      ...json(envelope(z.object({ type: z.string(), id: z.number(), role: z.string() }))),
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
  });
});

authRouter.post('/customer/otp/verify', loginLimiter, async (req, res) => {
  const body = validate(otpVerifyBody, req.body);
  sendOk(res, await verifyCustomerOtp(body.mobile, body.otp, body.deviceId));
});

authRouter.post('/staff/login', loginLimiter, async (req, res) => {
  const body = validate(staffLoginBody, req.body);
  sendOk(res, await loginStaff(body.username, body.password, body.deviceId));
});

authRouter.post('/refresh', loginLimiter, async (req, res) => {
  const body = validate(refreshBody, req.body);
  sendOk(res, await rotateRefreshToken(body.refreshToken, resolvePrincipal));
});

authRouter.post('/logout', async (req, res) => {
  const body = validate(refreshBody, req.body);
  await revokeRefreshToken(body.refreshToken);
  res.status(204).end();
});

authRouter.get('/session', authenticate, (req, res) => {
  sendOk(res, principalOf(req));
});
