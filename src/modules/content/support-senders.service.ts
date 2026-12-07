import { currentDateTime } from '../../common/time.js';
import { db } from '../../db/knex.js';
import { supportRepository } from '../../db/repositories/engagement.repository.js';
import { withTransaction } from '../../db/transaction.js';
import { logActivity } from '../../logging/activity.js';

/**
 * Support requests from shops and agents (owner, 2026-12-06). Stored in the same
 * support_requests table the admin Support screen reads, with user_id 0 (no customer),
 * and the real sender in api_support_senders (migration 20261206_000010).
 * The old submit_support_request stays customer-only.
 */

export type SupportSenderType = 'shop' | 'agent';
export const SUPPORT_MESSAGE_MAX = 5000;

export async function createSenderSupportRequest(type: SupportSenderType, senderId: number, message: string) {
  const id = await withTransaction(async (trx) => {
    const requestId = await supportRepository.create(0, message.slice(0, SUPPORT_MESSAGE_MAX), trx);
    await trx('api_support_senders').insert({
      support_request_id: requestId,
      sender_type: type,
      sender_id: senderId,
      created_at: currentDateTime(),
    });
    return requestId;
  });
  logActivity({
    action: 'support.request',
    actor: { type, id: senderId },
    entity: { type: 'support_requests', id },
    details: { length: message.length },
  });
  return { id };
}

/** The sender's own requests, newest first (at most 100). */
export async function listSenderSupportRequests(type: SupportSenderType, senderId: number) {
  const rows = (await db('api_support_senders as ss')
    .join('support_requests as s', 's.id', 'ss.support_request_id')
    .where({ 'ss.sender_type': type, 'ss.sender_id': senderId })
    .select('s.id', 's.message', 's.created_at', 's.is_read')
    .orderBy('s.id', 'desc')
    .limit(100)) as { id: number; message: string; created_at: string; is_read: string }[];
  return rows.map((r) => ({
    id: Number(r.id),
    message: r.message,
    createdAt: r.created_at,
    read: String(r.is_read) === '1',
  }));
}
