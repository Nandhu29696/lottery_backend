import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cache } from '../../common/cache.js';
import { currentTime, today } from '../../common/time.js';
import { env, isProduction } from '../../config/env.js';
import { bannersRepository } from '../../db/repositories/engagement.repository.js';
import { listPaymentAccountsWithUsage, type PaymentAccountUsage } from '../wallet/payment-accounts.service.js';

// ---------------------------------------------------------------------------
// Banners (PHP getBanners: start_date <= today <= end_date, no status filter)
// ---------------------------------------------------------------------------

export function listActiveBanners() {
  const day = today();
  return cache.getOrLoad(`banners:${day}`, 60, () => bannersRepository.listActiveOn(day));
}

// ---------------------------------------------------------------------------
// UPI deposit account rotation (PHP get_upi_details)
// ---------------------------------------------------------------------------

/** The 8 fixed IST slots used by the PHP code and stored in upi_details.time_slot. */
export function upiSlotFor(time: string): string {
  const t = time.slice(0, 5);
  if (t >= '06:00' && t < '09:00') return '06:00 AM - 09:00 AM';
  if (t >= '09:00' && t < '12:00') return '09:00 AM - 12:00 PM';
  if (t >= '12:00' && t < '15:00') return '12:00 PM - 03:00 PM';
  if (t >= '15:00' && t < '18:00') return '03:00 PM - 06:00 PM';
  if (t >= '18:00' && t < '20:00') return '06:00 PM - 08:00 PM';
  if (t >= '20:00' && t < '22:00') return '08:00 PM - 10:00 PM';
  if (t >= '22:00' || t < '02:00') return '10:00 PM - 02:00 AM';
  return '02:00 AM - 06:00 AM';
}

export interface UpiAccount extends PaymentAccountUsage {
  slot: string;
  qrCodeUrl: string;
}

const randomOf = <T>(items: T[]): T | undefined => items[Math.floor(Math.random() * items.length)];

/**
 * Pick an account that can take new deposits, preferring the current slot:
 * enabled, and with room left after today's approved deposits and the ones
 * still waiting for approval (so the limit is not passed). When every account
 * of the slot is full or off, another slot's account is used.
 */
export async function pickUpiAccount(): Promise<UpiAccount | null> {
  const accounts = await listPaymentAccountsWithUsage();
  const slot = upiSlotFor(currentTime());
  const available = accounts.filter((a) => a.routable);
  const account = randomOf(available.filter((a) => a.time_slot === slot)) ?? randomOf(available);
  if (!account) return null;
  return {
    ...account,
    slot,
    qrCodeUrl: uploadUrl(env.UPLOAD_DIR_QR, account.upi_qr_code),
  };
}

export function uploadUrl(folder: string, file: string): string {
  const baseUrl = resolveUploadPublicBaseUrl(env.UPLOAD_PUBLIC_BASE_URL, env.APP_PUBLIC_URL, isProduction);
  return `${baseUrl}/${folder}/${encodeURI(file)}`;
}

export function resolveUploadPublicBaseUrl(uploadBaseUrl: string, appPublicUrl: string, production: boolean): string {
  const uploadUrl = new URL(uploadBaseUrl);
  const appUrl = new URL(appPublicUrl);
  const isLoopback = (hostname: string) => ['localhost', '127.0.0.1', '0.0.0.0', '[::1]'].includes(hostname);

  if (production && isLoopback(uploadUrl.hostname) && !isLoopback(appUrl.hostname)) {
    uploadUrl.protocol = appUrl.protocol;
    uploadUrl.hostname = appUrl.hostname;
    uploadUrl.port = appUrl.port;
  }

  return uploadUrl.toString().replace(/\/+$/, '');
}

// ---------------------------------------------------------------------------
// Static policy pages (copies of the PHP views in backend-node/content/)
// ---------------------------------------------------------------------------

export const CONTENT_PAGES = ['terms', 'privacy', 'legal'] as const;
export type ContentPage = (typeof CONTENT_PAGES)[number];

const FILES: Record<ContentPage, string> = {
  terms: 'terms.html',
  privacy: 'privacy.html',
  legal: 'legal_policy.html',
};

// src/modules/content -> project root (same depth from dist/modules/content)
const contentDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../content');
const pages = new Map<ContentPage, string>();

export function contentPage(page: ContentPage): string {
  let html = pages.get(page);
  if (html === undefined) {
    html = readFileSync(path.join(contentDir, FILES[page]), 'utf8');
    pages.set(page, html);
  }
  return html;
}

/** PHP strip_tags(): removes tags only (text inside <style>/<script> is kept, as in PHP). */
export function stripTags(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '');
}
