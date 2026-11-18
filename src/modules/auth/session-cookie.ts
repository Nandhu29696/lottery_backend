import type { Request, Response } from 'express';
import { env, isProduction } from '../../config/env.js';
import { durationToSeconds } from './tokens.service.js';

/**
 * Cookie mode for the web panel (ADMIN_PANEL_PLAN.md A3). A browser should not
 * keep a 30-day refresh token where page scripts can read it, so when a request
 * carries `X-Session-Mode: cookie` the refresh token travels in an HttpOnly,
 * SameSite=Strict cookie limited to /api/v1/auth and is left out of the JSON body.
 * The access token (15 min) stays in the page's memory only.
 *
 * CSRF: the custom header cannot be sent cross-site without a CORS preflight,
 * which only CORS_ORIGINS pass, and SameSite=Strict keeps the cookie off
 * cross-site requests anyway. Apps that send no header keep the JSON mode.
 */

export const REFRESH_COOKIE = 'chakra_rt';
const cookiePath = () => `${env.API_V1_PREFIX}/auth`;

export const isCookieMode = (req: Request) => req.get('x-session-mode')?.toLowerCase() === 'cookie';

export function readRefreshCookie(req: Request): string | undefined {
  const header = req.get('cookie');
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === REFRESH_COOKIE) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

/**
 * Phase A9: a browser-session cookie (no Max-Age) — closing the browser ends the panel
 * session — and the server refuses a panel refresh token that was not renewed for
 * longer than the inactivity limit plus one access-token lifetime (see panelIdleSeconds).
 */
export function setRefreshCookie(req: Request, res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: isProduction || req.secure,
    path: cookiePath(),
  });
}

/**
 * The panel renews its token only when an API call finds the access token expired, so
 * an active person renews at least once per access-token lifetime. Anything quieter than
 * ADMIN_UI_IDLE_MINUTES + that lifetime has been signed out by the page already — the
 * server enforces it too, so a copied cookie or a tab left open elsewhere cannot revive it.
 */
export const panelIdleSeconds = () => env.ADMIN_UI_IDLE_MINUTES * 60 + durationToSeconds(env.JWT_ACCESS_EXPIRES_IN);

export function clearRefreshCookie(req: Request, res: Response): void {
  res.clearCookie(REFRESH_COOKIE, {
    httpOnly: true,
    sameSite: 'strict',
    secure: isProduction || req.secure,
    path: cookiePath(),
  });
}

/**
 * Sends a token pair: in cookie mode the refresh token goes into the cookie and
 * is removed from the body; otherwise the body is returned unchanged.
 */
export function withSessionCookie<T extends { refreshToken: string; refreshExpiresIn: number }>(
  req: Request,
  res: Response,
  pair: T,
): Omit<T, 'refreshToken'> | T {
  if (!isCookieMode(req)) return pair;
  setRefreshCookie(req, res, pair.refreshToken);
  const { refreshToken: _omitted, ...rest } = pair;
  return rest;
}
