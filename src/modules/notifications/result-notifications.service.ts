import nodemailer, { type Transporter } from 'nodemailer';
import { AppError, notFound } from '../../common/errors.js';
import { currentDateTime } from '../../common/time.js';
import { env } from '../../config/env.js';
import { db } from '../../db/knex.js';
import { auditRepository } from '../../db/repositories/system.repository.js';
import { logActivity } from '../../logging/activity.js';
import { logger } from '../../logging/logger.js';
import type { Principal } from '../auth/tokens.service.js';

/**
 * APPROVALS_RESULTS_NOTIFICATIONS_PLAN.md §7 (N1, decision D15): published results are
 * sent by e-mail and WhatsApp to the owner list, agents, shops and customers who opted in.
 *
 * - Secrets (SMTP password, WhatsApp token) come only from .env; they are never stored,
 *   returned or logged. The panel sees only whether a channel is configured.
 * - One row per message in api_notification_sends, with its status (queued, sent, failed,
 *   skipped) and the provider's answer or error, so each send's success or failure shows.
 * - A result is sent once per recipient and channel; failed sends can be sent again.
 */

export type Channel = 'email' | 'whatsapp';
export type RecipientKind = 'owner' | 'agent' | 'shop' | 'customer';
export const RECIPIENT_KINDS: RecipientKind[] = ['owner', 'agent', 'shop', 'customer'];
const GROUPS_KEY = 'notify.groups';

// ---------------------------------------------------------------------------
// Channels
// ---------------------------------------------------------------------------

export function channelStatus() {
  return {
    enabled: env.RESULT_NOTIFICATIONS_ENABLED,
    email: {
      configured: Boolean(env.SMTP_HOST && env.MAIL_FROM),
      from: env.MAIL_FROM || null,
      host: env.SMTP_HOST || null,
    },
    whatsapp: {
      configured:
        env.WHATSAPP_PROVIDER === 'meta' &&
        Boolean(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_TEMPLATE),
      provider: env.WHATSAPP_PROVIDER,
      template: env.WHATSAPP_TEMPLATE || null,
    },
  };
}

let transport: Transporter | null = null;
function mailer() {
  transport ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
  });
  return transport;
}

export interface ResultMessage {
  subject: string;
  text: string;
  /** WhatsApp template variables: {{1}} lottery and draw, {{2}} result */
  lotteryAndDraw: string;
  result: string;
}

/** Sends one message; returns the provider's id or throws with the provider's error. */
export type Sender = (channel: Channel, address: string, message: ResultMessage) => Promise<string | null>;

const realSender: Sender = async (channel, address, message) => {
  if (channel === 'email') {
    const info = await mailer().sendMail({
      from: env.MAIL_FROM,
      to: address,
      subject: message.subject,
      text: message.text,
    });
    return info.messageId ?? null;
  }
  const response = await fetch(
    `https://graph.facebook.com/${env.WHATSAPP_API_VERSION}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: address,
        type: 'template',
        template: {
          name: env.WHATSAPP_TEMPLATE,
          language: { code: env.WHATSAPP_TEMPLATE_LANGUAGE },
          components: [
            {
              type: 'body',
              parameters: [
                { type: 'text', text: message.lotteryAndDraw },
                { type: 'text', text: message.result },
              ],
            },
          ],
        },
      }),
      signal: AbortSignal.timeout(15_000),
    },
  );
  const body = (await response.json().catch(() => ({}))) as {
    messages?: { id?: string }[];
    error?: { message?: string; code?: number };
  };
  if (!response.ok) throw new Error(body.error?.message ?? `WhatsApp answered HTTP ${response.status}`);
  return body.messages?.[0]?.id ?? null;
};

let sender: Sender = realSender;
/** Tests replace the providers with a fake. */
export function setSender(fake: Sender | null) {
  sender = fake ?? realSender;
}

// ---------------------------------------------------------------------------
// Recipients
// ---------------------------------------------------------------------------

export async function notificationGroups(): Promise<RecipientKind[]> {
  const row = await db('api_settings').where('key', GROUPS_KEY).first();
  if (!row) return [...RECIPIENT_KINDS];
  return String(row.value)
    .split(',')
    .filter((k): k is RecipientKind => (RECIPIENT_KINDS as string[]).includes(k));
}

export async function setNotificationGroups(actor: Principal, groups: RecipientKind[]) {
  const value = [...new Set(groups)].join(',');
  const exists = await db('api_settings').where('key', GROUPS_KEY).first();
  const row = { value, updated_by_type: actor.type, updated_by_id: String(actor.id), updated_at: currentDateTime() };
  if (exists) await db('api_settings').where('key', GROUPS_KEY).update(row);
  else await db('api_settings').insert({ key: GROUPS_KEY, ...row });
  await auditRepository.record({
    actorType: actor.type,
    actorId: actor.id,
    action: 'notify.groups',
    after: { groups },
  });
  return notificationGroups();
}

/** WhatsApp numbers as the API wants them: country code, digits only (10-digit Indian numbers get 91). */
export const whatsappNumber = (mobile: string) => {
  const digits = String(mobile).replace(/\D/g, '');
  return digits.length === 10 ? `91${digits}` : digits;
};

interface Target {
  kind: RecipientKind;
  id: number;
  channel: Channel;
  address: string;
}

/** Everyone who should get this result, per the groups that are on. */
async function targets(): Promise<Target[]> {
  const groups = new Set(await notificationGroups());
  const out: Target[] = [];
  if (groups.has('owner') || groups.has('customer')) {
    const rows = (await db('api_notification_recipients')
      .where('active', 1)
      .whereIn(
        'kind',
        [...groups].filter((g) => g === 'owner' || g === 'customer'),
      )
      .select('id', 'kind', 'channel', 'address', 'opted_in_at')) as {
      id: number;
      kind: RecipientKind;
      channel: Channel;
      address: string;
      opted_in_at: string | null;
    }[];
    for (const r of rows) {
      if (r.kind === 'customer' && !r.opted_in_at) continue;
      out.push({ kind: r.kind, id: r.id, channel: r.channel, address: r.address });
    }
  }
  if (groups.has('agent')) {
    const agents = (await db('agents').where('status', 'active').select('id', 'phone', 'email')) as {
      id: number;
      phone: string | null;
      email: string | null;
    }[];
    for (const a of agents) {
      if (a.email && /@/.test(a.email))
        out.push({ kind: 'agent', id: a.id, channel: 'email', address: a.email.trim() });
      if (a.phone && String(a.phone).replace(/\D/g, '').length >= 10)
        out.push({ kind: 'agent', id: a.id, channel: 'whatsapp', address: whatsappNumber(a.phone) });
    }
  }
  if (groups.has('shop')) {
    const shops = (await db('api_shops').where('status', 1).select('id', 'mobile')) as { id: number; mobile: string }[];
    for (const s of shops) out.push({ kind: 'shop', id: s.id, channel: 'whatsapp', address: whatsappNumber(s.mobile) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The message
// ---------------------------------------------------------------------------

const POSITIONS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];

export async function resultMessage(kind: 'digits' | 'kubera', drawId: number): Promise<ResultMessage> {
  const draw = await db(kind === 'digits' ? 'lotterygames' : 'kubera_lotterygames')
    .where('id', drawId)
    .first();
  if (!draw) throw notFound('Draw not found');
  const lottery = await db('ticket_category').where('id', Number(draw.sub_category)).first();
  const name = String(lottery?.sub_category ?? (kind === 'digits' ? 'Lottery' : 'Kubera')).trim();
  const when = `${draw.draw_date} ${String(draw.draw_time).slice(0, 5)}`;
  let result: string;
  if (kind === 'digits') {
    const row = await db('draw_results').where('game_name', String(drawId)).first();
    if (!row) throw new AppError(409, 'RESULT_NOT_DECLARED', 'This draw has no published result');
    result = String(row.winning_numbers);
  } else {
    const row = await db('kubera_draw_results').where('game_name', String(drawId)).first();
    if (!row) throw new AppError(409, 'RESULT_NOT_DECLARED', 'This draw has no published result');
    result = POSITIONS.map((p) => `${p}=${row[`winning_numbers_${p.toLowerCase()}`]}`).join(' ');
  }
  const lotteryAndDraw = `${name} · ${when}`;
  return {
    subject: `Result: ${lotteryAndDraw}`,
    text: `${name}\nDraw: ${when}\nResult: ${result}\n\nThis is an automatic message.`,
    lotteryAndDraw,
    result,
  };
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

/** Queues one message per recipient and channel (once per result), then sends the queue. */
export async function notifyResult(kind: 'digits' | 'kubera', drawId: number) {
  const status = channelStatus();
  const message = await resultMessage(kind, drawId);
  const now = currentDateTime();
  for (const t of await targets()) {
    const configured = status[t.channel].configured;
    await db('api_notification_sends')
      .insert({
        draw_kind: kind,
        draw_id: drawId,
        channel: t.channel,
        recipient_kind: t.kind,
        recipient_id: t.id,
        address: t.address,
        status: configured ? 'queued' : 'skipped',
        error: configured ? null : `${t.channel === 'email' ? 'E-mail' : 'WhatsApp'} is not configured`,
        created_at: now,
      })
      .onConflict(['draw_kind', 'draw_id', 'channel', 'recipient_kind', 'recipient_id'])
      .ignore();
  }
  return sendQueued(kind, drawId, message);
}

async function sendQueued(kind: 'digits' | 'kubera', drawId: number, message: ResultMessage, onlyId?: number) {
  const query = db('api_notification_sends').where({ draw_kind: kind, draw_id: drawId, status: 'queued' });
  if (onlyId) query.where('id', onlyId);
  const queued = (await query.select('id', 'channel', 'address')) as {
    id: number;
    channel: Channel;
    address: string;
  }[];
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < queued.length; i += 5) {
    await Promise.all(
      queued.slice(i, i + 5).map(async (row) => {
        try {
          const providerId = await sender(row.channel, row.address, message);
          await db('api_notification_sends')
            .where('id', row.id)
            .update({
              status: 'sent',
              provider_message_id: providerId,
              error: null,
              sent_at: currentDateTime(),
              attempts: db.raw('attempts + 1'),
            });
          sent += 1;
        } catch (error) {
          await db('api_notification_sends')
            .where('id', row.id)
            .update({
              status: 'failed',
              error: String((error as Error).message ?? error).slice(0, 300),
              attempts: db.raw('attempts + 1'),
            });
          failed += 1;
        }
      }),
    );
  }
  logActivity({ action: 'notify.result', entity: { type: kind, id: drawId }, details: { sent, failed } });
  return { queued: queued.length, sent, failed };
}

/** Sends a published result now, after it is declared (never blocks or fails the declaration). */
export function notifyResultInBackground(kind: 'digits' | 'kubera', drawId: number) {
  if (!env.RESULT_NOTIFICATIONS_ENABLED) return;
  setImmediate(() => {
    notifyResult(kind, drawId).catch((error: unknown) =>
      logger.warn({ err: error, kind, drawId }, 'result notifications could not be sent'),
    );
  });
}

/** Sends again a failed or skipped message (e.g. after fixing the settings). */
export async function retrySend(actor: Principal, id: number) {
  const row = await db('api_notification_sends').where('id', id).first();
  if (!row) throw notFound('Message not found');
  if (row.status === 'sent') throw new AppError(409, 'ALREADY_SENT', 'This message was already sent');
  if (!channelStatus()[row.channel as Channel].configured) {
    throw new AppError(
      409,
      'CHANNEL_NOT_CONFIGURED',
      `${row.channel === 'email' ? 'E-mail' : 'WhatsApp'} is not configured`,
    );
  }
  await db('api_notification_sends').where('id', id).update({ status: 'queued', error: null });
  await auditRepository.record({
    actorType: actor.type,
    actorId: actor.id,
    action: 'notify.retry',
    entityType: 'api_notification_sends',
    entityId: id,
  });
  const message = await resultMessage(row.draw_kind, Number(row.draw_id));
  await sendQueued(row.draw_kind, Number(row.draw_id), message, id);
  return db('api_notification_sends').where('id', id).first();
}

export async function listSends(
  filter: { drawKind?: 'digits' | 'kubera'; drawId?: number; status?: string; channel?: Channel },
  offset: number,
  limit: number,
) {
  const q = db('api_notification_sends');
  if (filter.drawKind) q.where('draw_kind', filter.drawKind);
  if (filter.drawId) q.where('draw_id', filter.drawId);
  if (filter.status) q.where('status', filter.status);
  if (filter.channel) q.where('channel', filter.channel);
  const [rows, total, counts] = await Promise.all([
    q.clone().orderBy('id', 'desc').offset(offset).limit(limit),
    q.clone().count({ n: '*' }).first(),
    q.clone().clearSelect().select('status').count({ n: '*' }).groupBy('status'),
  ]);
  const mask = (address: string) =>
    address.includes('@')
      ? address.replace(/^(.).*(@.*)$/, '$1***$2')
      : `${'*'.repeat(Math.max(0, address.length - 4))}${address.slice(-4)}`;
  return {
    total: Number((total as { n?: number } | undefined)?.n ?? 0),
    counts: Object.fromEntries((counts as { status: string; n: number }[]).map((c) => [c.status, Number(c.n)])),
    rows: (rows as Record<string, unknown>[]).map((r) => ({
      id: r.id,
      drawKind: r.draw_kind,
      drawId: r.draw_id,
      channel: r.channel,
      recipientKind: r.recipient_kind,
      address: mask(String(r.address)),
      status: r.status,
      error: r.error,
      attempts: r.attempts,
      createdAt: r.created_at,
      sentAt: r.sent_at,
    })),
  };
}

// ---------------------------------------------------------------------------
// Owner list and customer opt-in
// ---------------------------------------------------------------------------

export function listOwnerRecipients() {
  return db('api_notification_recipients').where('kind', 'owner').orderBy('id');
}

export async function addOwnerRecipient(actor: Principal, input: { channel: Channel; address: string; name?: string }) {
  const address = input.channel === 'whatsapp' ? whatsappNumber(input.address) : input.address.trim().toLowerCase();
  const existing = await db('api_notification_recipients').where({ channel: input.channel, address }).first();
  if (existing) throw new AppError(409, 'RECIPIENT_EXISTS', 'This address is already on the list');
  const [id] = await db('api_notification_recipients').insert({
    channel: input.channel,
    kind: 'owner',
    address,
    name: input.name ?? null,
    active: 1,
  });
  await auditRepository.record({
    actorType: actor.type,
    actorId: actor.id,
    action: 'notify.recipient.add',
    entityId: id,
  });
  return { id: Number(id), channel: input.channel, address, name: input.name ?? null };
}

export async function removeOwnerRecipient(actor: Principal, id: number) {
  const n = await db('api_notification_recipients').where({ id, kind: 'owner' }).delete();
  if (!n) throw notFound('Recipient not found');
  await auditRepository.record({
    actorType: actor.type,
    actorId: actor.id,
    action: 'notify.recipient.remove',
    entityId: id,
  });
}

/** A customer agrees (or stops agreeing) to get results on WhatsApp at their mobile number. */
export async function setCustomerOptIn(userId: number, optIn: boolean) {
  const user = await db('users').where('id', userId).select('mobileNo').first();
  if (!user) throw notFound('User not found');
  const address = whatsappNumber(user.mobileNo);
  const existing = await db('api_notification_recipients')
    .where({ channel: 'whatsapp', kind: 'customer', ref_id: userId })
    .first();
  if (existing) {
    await db('api_notification_recipients')
      .where('id', existing.id)
      .update({ active: optIn ? 1 : 0, opted_in_at: optIn ? currentDateTime() : null, address });
  } else if (optIn) {
    await db('api_notification_recipients')
      .insert({
        channel: 'whatsapp',
        kind: 'customer',
        ref_id: userId,
        address,
        active: 1,
        opted_in_at: currentDateTime(),
      })
      .onConflict(['channel', 'address'])
      .merge({ kind: 'customer', ref_id: userId, active: 1, opted_in_at: currentDateTime() });
  }
  logActivity({ action: optIn ? 'notify.optin' : 'notify.optout', actor: { type: 'customer', id: userId } });
  return { whatsappResults: optIn };
}

export async function customerOptIn(userId: number) {
  const row = await db('api_notification_recipients')
    .where({ channel: 'whatsapp', kind: 'customer', ref_id: userId, active: 1 })
    .whereNotNull('opted_in_at')
    .first();
  return { whatsappResults: Boolean(row) };
}
