import { cache } from '../../common/cache.js';
import { notFound } from '../../common/errors.js';
import { pageMeta, toOffset, type Pagination } from '../../common/pagination.js';
import { currentDateTime } from '../../common/time.js';
import { encryptedName, storeUpload, timestampedName } from '../../common/uploads.js';
import { env } from '../../config/env.js';
import { db } from '../../db/knex.js';
import type { BannersRow, NotificationsRow, UpiDetailsRow } from '../../db/schema.generated.js';
import { withTransaction } from '../../db/transaction.js';
import type { Principal } from '../auth/tokens.service.js';
import { uploadUrl } from '../content/content.service.js';
import { audit, invalidField } from './admin-common.js';
import { listPaymentAccountsWithUsage, type PaymentAccountStatus } from '../wallet/payment-accounts.service.js';

/**
 * Banners, UPI payment accounts, notifications and support requests
 * (PHP Banner, Upi, Notification, Support controllers).
 * Files are stored under the PHP folders and names so the PHP panel and the
 * apps keep finding them.
 */

// ---------------------------------------------------------------------------
// Banners
// ---------------------------------------------------------------------------

const bannerView = (b: BannersRow) => ({
  id: b.id,
  title: b.title,
  description: b.description,
  imageUrl: b.image,
  startDate: b.start_date,
  endDate: b.end_date,
  status: b.status,
});

export async function listBanners() {
  return (await db<BannersRow>('banners').orderBy('id', 'desc')).map(bannerView);
}

export interface BannerInput {
  title?: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  status?: 'active' | 'inactive';
}

/** The banners folder stores the full public URL in `banners.image`, like PHP base_url('uploads/banners/…'). */
async function storeBannerImage(file: Express.Multer.File) {
  const stored = await storeUpload(file, env.UPLOAD_DIR_BANNERS, timestampedName, env.UPLOAD_ALLOWED_IMAGE_TYPES);
  return uploadUrl(env.UPLOAD_DIR_BANNERS, stored.fileName);
}

function checkDates(start: string | undefined, end: string | undefined) {
  if (start && end && end < start) throw invalidField('endDate', 'End date must be on or after the start date');
}

export async function createBanner(
  input: Required<BannerInput>,
  image: Express.Multer.File | undefined,
  actor: Principal,
) {
  if (!image) throw invalidField('image', 'An image is required');
  checkDates(input.startDate, input.endDate);
  const imageUrl = await storeBannerImage(image);
  const row = {
    title: input.title,
    description: input.description,
    start_date: input.startDate,
    end_date: input.endDate,
    status: input.status,
    image: imageUrl,
  };
  const id = await withTransaction(async (trx) => {
    const [newId] = await trx('banners').insert(row);
    await audit(actor, 'admin.banner.create', { type: 'banners', id: Number(newId) }, { after: row }, trx);
    return Number(newId);
  });
  cache.invalidate('banners:');
  return bannerView({ id, ...row } as BannersRow);
}

export async function updateBanner(
  id: number,
  input: BannerInput,
  image: Express.Multer.File | undefined,
  actor: Principal,
) {
  const imageUrl = image ? await storeBannerImage(image) : undefined;
  const after = await withTransaction(async (trx) => {
    const before = await trx<BannersRow>('banners').where('id', id).forUpdate().first();
    if (!before) throw notFound('Banner not found');
    const changes: Partial<BannersRow> = {};
    if (input.title !== undefined) changes.title = input.title;
    if (input.description !== undefined) changes.description = input.description;
    if (input.startDate !== undefined) changes.start_date = input.startDate;
    if (input.endDate !== undefined) changes.end_date = input.endDate;
    if (input.status !== undefined) changes.status = input.status;
    if (imageUrl) changes.image = imageUrl;
    checkDates(changes.start_date ?? before.start_date, changes.end_date ?? before.end_date);
    if (Object.keys(changes).length) await trx('banners').where('id', id).update(changes);
    await audit(actor, 'admin.banner.update', { type: 'banners', id }, { before, after: changes }, trx);
    return { ...before, ...changes };
  });
  cache.invalidate('banners:');
  return bannerView(after);
}

/** PHP delete_banner: the row only (the image file stays, as in PHP). */
export async function deleteBanner(id: number, actor: Principal) {
  await withTransaction(async (trx) => {
    const before = await trx<BannersRow>('banners').where('id', id).forUpdate().first();
    if (!before) throw notFound('Banner not found');
    await trx('banners').where('id', id).delete();
    await audit(actor, 'admin.banner.delete', { type: 'banners', id }, { before }, trx);
  });
  cache.invalidate('banners:');
  return { id, deleted: true };
}

// ---------------------------------------------------------------------------
// UPI payment accounts (upi_details)
// ---------------------------------------------------------------------------

/** The 8 slots offered by the PHP form (and used by the deposit rotation). */
export const UPI_TIME_SLOTS = [
  '06:00 AM - 09:00 AM',
  '09:00 AM - 12:00 PM',
  '12:00 PM - 03:00 PM',
  '03:00 PM - 06:00 PM',
  '06:00 PM - 08:00 PM',
  '08:00 PM - 10:00 PM',
  '10:00 PM - 02:00 AM',
  '02:00 AM - 06:00 AM',
] as const;

const upiView = (u: UpiDetailsRow) => ({
  id: u.id,
  name: u.name,
  upiId: u.upi_id,
  timeSlot: u.time_slot,
  qrCodeUrl: u.upi_qr_code ? uploadUrl(env.UPLOAD_DIR_QR, u.upi_qr_code) : null,
});

/** Last time staff switched each account off (from the audit log), with who did it. */
async function lastDisabledBy(ids: number[]) {
  if (!ids.length) return new Map<number, { by: string | null; at: string }>();
  const latest = db('api_audit_log')
    .where('action', 'admin.payment_account.disable')
    .where('entity_type', 'upi_details')
    .whereIn(
      'entity_id',
      ids.map((id) => String(id)),
    )
    .groupBy('entity_id')
    .max({ id: 'id' })
    .as('latest');
  const rows = (await db('api_audit_log as l')
    .join(latest, 'latest.id', 'l.id')
    .leftJoin('admin as a', function joinAdmin() {
      this.on('a.id', '=', 'l.actor_id').andOn('l.actor_type', '=', db.raw('?', ['admin']));
    })
    .select('l.entity_id', 'l.created_at', 'a.username')) as {
    entity_id: string;
    created_at: Date | string;
    username: string | null;
  }[];
  return new Map(
    rows.map((r) => [
      Number(r.entity_id),
      {
        by: r.username ?? null,
        at: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      },
    ]),
  );
}

const STATUS_REASON: Record<PaymentAccountStatus, string> = {
  receiving: 'Customers can be sent to this account.',
  disabled: 'Switched off by staff.',
  limit_reached: 'Approved deposits today reached the daily limit. It takes new deposits again tomorrow.',
  limit_reserved:
    'Deposits waiting for approval would fill the rest of the daily limit, so new customers are sent to another account. The waiting deposits can still be approved.',
};

export async function listPaymentAccounts() {
  const accounts = await listPaymentAccountsWithUsage();
  const disabled = await lastDisabledBy(accounts.filter((a) => a.enabled !== 1).map((a) => a.id));
  return accounts.map((account) => {
    const off = account.status === 'disabled' ? disabled.get(account.id) : undefined;
    return {
      ...upiView(account as UpiDetailsRow),
      enabled: account.enabled === 1,
      dailyLimit: account.dailyLimit,
      acceptedToday: account.acceptedToday,
      remainingToday: account.remainingToday,
      limitReached: account.limitReached,
      // owner 2026-12-08: deposits waiting for approval (not counted in acceptedToday)
      pendingCount: account.pendingCount,
      pendingAmount: account.pendingAmount,
      availableForNew: account.availableForNew,
      status: account.status,
      statusReason: STATUS_REASON[account.status],
      disabledBy: off?.by ?? null,
      disabledAt: off?.at ?? null,
    };
  });
}

async function storeQr(file: Express.Multer.File) {
  return (await storeUpload(file, env.UPLOAD_DIR_QR, encryptedName, env.UPLOAD_ALLOWED_IMAGE_TYPES)).fileName;
}

const DEFAULT_DAILY_LIMIT = '100000.00';

export async function createPaymentAccount(
  input: { name: string; upiId: string; timeSlot: string; dailyLimit?: number },
  qr: Express.Multer.File | undefined,
  actor: Principal,
) {
  if (!qr) throw invalidField('qrCode', 'The UPI QR code image is required');
  const row = { name: input.name, upi_id: input.upiId, time_slot: input.timeSlot, upi_qr_code: await storeQr(qr) };
  const id = await withTransaction(async (trx) => {
    const [newId] = await trx('upi_details').insert(row);
    const enabledAccount = await trx('upi_details as u')
      .join('api_payment_account_settings as s', 's.account_id', 'u.id')
      .where('u.time_slot', input.timeSlot)
      .where('s.enabled', 1)
      .first('u.id');
    const dailyLimit = input.dailyLimit === undefined ? DEFAULT_DAILY_LIMIT : input.dailyLimit.toFixed(2);
    await trx('api_payment_account_settings').insert({
      account_id: Number(newId),
      enabled: enabledAccount ? 0 : 1,
      daily_limit: dailyLimit,
    });
    await audit(
      actor,
      'admin.payment_account.create',
      { type: 'upi_details', id: Number(newId) },
      { after: { ...row, dailyLimit } },
      trx,
    );
    return Number(newId);
  });
  cache.invalidate('upi:accounts');
  return upiView({ id, ...row });
}

export async function setPaymentAccountEnabled(id: number, enabled: boolean, actor: Principal) {
  await withTransaction(async (trx) => {
    const account = await trx<UpiDetailsRow>('upi_details').where('id', id).forUpdate().first();
    if (!account) throw notFound('Payment account not found');
    const settings = await trx('api_payment_account_settings').where('account_id', id).forUpdate().first();
    if (!settings) {
      await trx('api_payment_account_settings').insert({
        account_id: id,
        enabled: enabled ? 1 : 0,
        daily_limit: DEFAULT_DAILY_LIMIT,
      });
    } else {
      await trx('api_payment_account_settings')
        .where('account_id', id)
        .update({ enabled: enabled ? 1 : 0 });
    }
    await audit(
      actor,
      enabled ? 'admin.payment_account.enable' : 'admin.payment_account.disable',
      { type: 'upi_details', id },
      { before: { enabled: Number(settings?.enabled ?? 0) === 1 }, after: { enabled } },
      trx,
    );
  });
  return { id, enabled };
}

export async function updatePaymentAccount(
  id: number,
  input: { name?: string; upiId?: string; timeSlot?: string; dailyLimit?: number },
  qr: Express.Multer.File | undefined,
  actor: Principal,
) {
  const qrFile = qr ? await storeQr(qr) : undefined;
  const after = await withTransaction(async (trx) => {
    const before = await trx<UpiDetailsRow>('upi_details').where('id', id).forUpdate().first();
    if (!before) throw notFound('Payment account not found');
    const changes: Partial<UpiDetailsRow> = {};
    if (input.name !== undefined) changes.name = input.name;
    if (input.upiId !== undefined) changes.upi_id = input.upiId;
    if (input.timeSlot !== undefined) changes.time_slot = input.timeSlot;
    if (qrFile) changes.upi_qr_code = qrFile;
    if (Object.keys(changes).length) await trx('upi_details').where('id', id).update(changes);
    let limitChange: { before: string | null; after: string } | null = null;
    if (input.dailyLimit !== undefined) {
      // the owner can raise or lower an account's daily deposit limit (default ₹1,00,000)
      const settings = await trx('api_payment_account_settings').where('account_id', id).forUpdate().first();
      const dailyLimit = input.dailyLimit.toFixed(2);
      if (settings)
        await trx('api_payment_account_settings').where('account_id', id).update({ daily_limit: dailyLimit });
      else await trx('api_payment_account_settings').insert({ account_id: id, enabled: 0, daily_limit: dailyLimit });
      limitChange = { before: settings ? String(settings.daily_limit) : null, after: dailyLimit };
    }
    await audit(
      actor,
      'admin.payment_account.update',
      { type: 'upi_details', id },
      {
        before: { ...before, dailyLimit: limitChange?.before },
        after: { ...changes, ...(limitChange ? { dailyLimit: limitChange.after } : {}) },
      },
      trx,
    );
    return { ...before, ...changes };
  });
  cache.invalidate('upi:accounts');
  return upiView(after);
}

export async function deletePaymentAccount(id: number, actor: Principal) {
  await withTransaction(async (trx) => {
    const before = await trx<UpiDetailsRow>('upi_details').where('id', id).forUpdate().first();
    if (!before) throw notFound('Payment account not found');
    await trx('upi_details').where('id', id).delete();
    await audit(actor, 'admin.payment_account.delete', { type: 'upi_details', id }, { before }, trx);
  });
  cache.invalidate('upi:accounts');
  return { id, deleted: true };
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

/**
 * PHP user_notifications groups the per-customer rows by sent_date (one entry per
 * broadcast). Node groups by sent date, title and message and adds the counts.
 */
export async function listNotifications(page: Pagination) {
  const { offset, limit } = toOffset(page);
  const grouped = db('notifications')
    .select('sent_date', 'title', 'message')
    .min({ id: 'id' })
    .count({ recipients: '*' })
    .sum({ read: 'read_status' })
    .groupBy('sent_date', 'title', 'message');
  const [rows, total] = await Promise.all([
    grouped.clone().orderBy('sent_date', 'desc').orderByRaw('MIN(id) DESC').offset(offset).limit(limit),
    db.from(grouped.clone().as('g')).count({ n: '*' }).first(),
  ]);
  return {
    notifications: (
      rows as {
        id: number;
        sent_date: string | null;
        title: string;
        message: string;
        recipients: string;
        read: string;
      }[]
    ).map((n) => ({
      id: n.id,
      title: n.title,
      message: n.message,
      sentDate: n.sent_date,
      recipients: Number(n.recipients),
      read: Number(n.read ?? 0),
    })),
    meta: pageMeta(page, Number((total as { n?: number | string } | undefined)?.n ?? 0)),
  };
}

/**
 * PHP save_notification sends to every customer with one INSERT per customer.
 * Node: one INSERT … SELECT for a broadcast (fast for any number of customers),
 * or a single customer when `userId` is given.
 */
export async function sendNotification(input: { title: string; message: string; userId?: number }, actor: Principal) {
  const sentDate = currentDateTime();
  const recipients = await withTransaction(async (trx) => {
    let count: number;
    if (input.userId) {
      if (!(await trx('users').where('id', input.userId).first())) throw invalidField('userId', 'Unknown customer');
      await trx('notifications').insert({
        user_id: String(input.userId),
        title: input.title,
        message: input.message,
        read_status: 0,
        sent_date: sentDate,
      });
      count = 1;
    } else {
      const [result] = (await trx.raw(
        'INSERT INTO notifications (user_id, title, message, read_status, sent_date) SELECT id, ?, ?, 0, ? FROM users ORDER BY id',
        [input.title, input.message, sentDate],
      )) as [{ affectedRows: number }];
      count = result.affectedRows;
    }
    await audit(
      actor,
      'admin.notification.send',
      { type: 'notifications' },
      { after: { ...input, sentDate, recipients: count } },
      trx,
    );
    return count;
  });
  return { title: input.title, message: input.message, sentDate, recipients };
}

async function notificationGroup(id: number) {
  const row = await db<NotificationsRow>('notifications').where('id', id).first();
  if (!row) throw notFound('Notification not found');
  return row;
}

const sameGroup = (row: NotificationsRow) => ({ sent_date: row.sent_date, title: row.title, message: row.message });

/** Edits a notification and every other copy of the same broadcast (PHP's edit page failed on a missing column). */
export async function updateNotification(id: number, input: { title?: string; message?: string }, actor: Principal) {
  const row = await notificationGroup(id);
  const changes: Partial<NotificationsRow> = {};
  if (input.title !== undefined) changes.title = input.title;
  if (input.message !== undefined) changes.message = input.message;
  const updated = await withTransaction(async (trx) => {
    const n = Object.keys(changes).length ? await trx('notifications').where(sameGroup(row)).update(changes) : 0;
    await audit(
      actor,
      'admin.notification.update',
      { type: 'notifications', id },
      { before: row, after: { ...changes, updated: n } },
      trx,
    );
    return n;
  });
  return { id, updated };
}

/** PHP delete_notification removes one row; `wholeBroadcast` removes every copy of that broadcast. */
export async function deleteNotification(id: number, wholeBroadcast: boolean, actor: Principal) {
  const row = await notificationGroup(id);
  const deleted = await withTransaction(async (trx) => {
    const n = wholeBroadcast
      ? await trx('notifications').where(sameGroup(row)).delete()
      : await trx('notifications').where('id', id).delete();
    await audit(
      actor,
      'admin.notification.delete',
      { type: 'notifications', id },
      { before: row, after: { deleted: n } },
      trx,
    );
    return n;
  });
  return { id, deleted };
}

// ---------------------------------------------------------------------------
// Support requests
// ---------------------------------------------------------------------------

/** Customer requests come from the app; shop and agent requests carry their sender in api_support_senders. */
export async function listSupportRequests(
  filter: { unread?: boolean; sender?: 'customer' | 'shop' | 'agent' },
  page: Pagination,
) {
  const base = db('support_requests as s').leftJoin('api_support_senders as ss', 'ss.support_request_id', 's.id');
  if (filter.unread) base.where('s.is_read', '0');
  if (filter.sender === 'customer') base.whereNull('ss.support_request_id');
  else if (filter.sender) base.where('ss.sender_type', filter.sender);
  const { offset, limit } = toOffset(page);
  const [rows, total] = await Promise.all([
    base
      .clone()
      .leftJoin('users as u', function () {
        this.on('u.id', '=', 's.user_id').andOnNull('ss.support_request_id');
      })
      .leftJoin('api_shops as sh', function () {
        this.on('sh.id', '=', 'ss.sender_id').andOnVal('ss.sender_type', '=', 'shop');
      })
      .leftJoin('agents as ag', function () {
        this.on('ag.id', '=', 'ss.sender_id').andOnVal('ss.sender_type', '=', 'agent');
      })
      // owner 2026-12-08: show clearly who sent it — the customer's agent, the shop's region and area
      .leftJoin('agents as ca', 'ca.id', 'u.agent_id')
      .leftJoin('api_shop_regions as sr', 'sr.id', 'sh.region_id')
      .leftJoin('api_shop_areas as sa', 'sa.id', 'sh.area_id')
      .select(
        's.*',
        'u.user_name',
        'u.mobileNo',
        'ss.sender_type',
        'ss.sender_id',
        'sh.shop_name',
        'sh.unique_name',
        'sh.mobile as shop_mobile',
        'ag.name as agent_name',
        'ag.phone as agent_phone',
        'ag.referral_code as agent_code',
        'ca.name as customer_agent_name',
        'ca.referral_code as customer_agent_code',
        'sr.name as shop_region',
        'sa.name as shop_area',
      )
      .orderBy('s.id', 'desc')
      .offset(offset)
      .limit(limit),
    base.clone().count({ n: '*' }).first(),
  ]);
  return {
    requests: (
      rows as {
        id: number;
        user_id: number;
        message: string;
        created_at: string;
        is_read: string;
        user_name: string | null;
        mobileNo: string | null;
        sender_type: 'shop' | 'agent' | null;
        sender_id: number | null;
        shop_name: string | null;
        unique_name: string | null;
        shop_mobile: string | null;
        agent_name: string | null;
        agent_phone: string | null;
        agent_code: string | null;
        customer_agent_name: string | null;
        customer_agent_code: string | null;
        shop_region: string | null;
        shop_area: string | null;
      }[]
    ).map((s) => ({
      id: s.id,
      userId: s.user_id,
      customerName: s.user_name,
      customerMobile: s.mobileNo,
      sender:
        s.sender_type === 'shop'
          ? {
              type: 'shop' as const,
              id: Number(s.sender_id),
              name: s.shop_name ? `${s.shop_name} (${s.unique_name ?? ''})` : null,
              mobile: s.shop_mobile,
              code: s.unique_name,
              region: s.shop_region,
              area: s.shop_area,
            }
          : s.sender_type === 'agent'
            ? {
                type: 'agent' as const,
                id: Number(s.sender_id),
                name: s.agent_name,
                mobile: s.agent_phone,
                code: s.agent_code,
              }
            : {
                type: 'customer' as const,
                id: s.user_id,
                name: s.user_name,
                mobile: s.mobileNo,
                agentName: s.customer_agent_name,
                agentCode: s.customer_agent_code,
              },
      message: s.message,
      createdAt: s.created_at,
      read: String(s.is_read) === '1',
    })),
    meta: pageMeta(page, Number((total as { n?: number | string } | undefined)?.n ?? 0)),
  };
}

/** PHP marks every request read when the support page is opened; Node does it on request (all or some ids). */
export async function markSupportRead(ids: number[] | undefined) {
  const query = db('support_requests').where('is_read', '0');
  if (ids?.length) query.whereIn('id', ids);
  return { updated: await query.update({ is_read: '1' }) };
}
