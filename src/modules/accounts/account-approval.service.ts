import type { Knex } from 'knex';
import { AppError, notFound } from '../../common/errors.js';
import { currentDateTime } from '../../common/time.js';
import { env } from '../../config/env.js';
import { db } from '../../db/knex.js';
import { auditRepository } from '../../db/repositories/system.repository.js';
import { withTransaction } from '../../db/transaction.js';
import { logActivity } from '../../logging/activity.js';
import type { Principal } from '../auth/tokens.service.js';

/**
 * APPROVALS_RESULTS_NOTIFICATIONS_PLAN.md §2 (L1, L2): accounts are activated by an
 * explicit approval, with who approved and when.
 *
 * - Customers: with CUSTOMER_APPROVAL_REQUIRED on, a new sign-up waits (`pending`) until
 *   an admin approves it. Customers who had an account before approvals started have no
 *   row and count as approved (decision D16). With the switch off, sign-ups are recorded
 *   as approved by the system, so the history is complete either way.
 * - Shops: their activation (api_shops.status) is recorded here too, with the approver.
 *
 * The `users` table is not changed.
 */

export type SubjectKind = 'customer' | 'shop';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

type Exec = Knex | Knex.Transaction;

export interface ApprovalRow {
  id: number;
  subject_type: SubjectKind;
  subject_id: number;
  status: ApprovalStatus;
  reason: string | null;
  decided_by_type: string | null;
  decided_by_id: string | null;
  decided_at: string | null;
  created_at: string;
}

export function findApproval(kind: SubjectKind, id: number, exec: Exec = db): Promise<ApprovalRow | undefined> {
  return exec<ApprovalRow>('api_account_approvals').where({ subject_type: kind, subject_id: id }).first();
}

/** Records the state of an account (insert or update), with the approver. */
export async function recordApproval(
  exec: Exec,
  kind: SubjectKind,
  id: number,
  status: ApprovalStatus,
  by: { type: string; id: string | number } | null,
  reason: string | null = null,
) {
  const now = currentDateTime();
  const decided =
    status === 'pending'
      ? { decided_by_type: null, decided_by_id: null, decided_at: null }
      : { decided_by_type: by?.type ?? 'system', decided_by_id: by ? String(by.id) : null, decided_at: now };
  const existing = await findApproval(kind, id, exec);
  if (existing) {
    await exec('api_account_approvals')
      .where('id', existing.id)
      .update({ status, reason, ...decided });
  } else {
    await exec('api_account_approvals').insert({
      subject_type: kind,
      subject_id: id,
      status,
      reason,
      ...decided,
      created_at: now,
    });
  }
}

/** Called when a customer signs up (v1 and legacy). */
export function recordCustomerSignup(exec: Exec, userId: number) {
  return env.CUSTOMER_APPROVAL_REQUIRED
    ? recordApproval(exec, 'customer', userId, 'pending', null)
    : recordApproval(exec, 'customer', userId, 'approved', { type: 'system', id: 'approval-not-required' });
}

const MESSAGES = {
  pending: 'Your account is waiting for approval',
  rejected: 'Your account was not approved. Please contact support',
} as const;

/** The state that decides whether a customer may sign in and use the app. */
export async function customerApprovalStatus(userId: number, exec: Exec = db): Promise<ApprovalStatus> {
  const row = await findApproval('customer', userId, exec);
  return row?.status ?? 'approved'; // no row: account from before approvals started (D16)
}

/** Refuses a customer whose account is not approved (sign-in, refresh, purchases, deposits, withdrawals). */
export async function assertCustomerApproved(userId: number, exec: Exec = db): Promise<void> {
  const status = await customerApprovalStatus(userId, exec);
  if (status === 'approved') return;
  throw new AppError(403, status === 'pending' ? 'ACCOUNT_PENDING' : 'ACCOUNT_REJECTED', MESSAGES[status]);
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export async function listApprovals(
  filter: { kind?: SubjectKind; status?: ApprovalStatus },
  offset: number,
  limit: number,
) {
  const base = db('api_account_approvals as ap')
    .leftJoin('users as u', function joinUser() {
      this.on('u.id', '=', 'ap.subject_id').andOnVal('ap.subject_type', '=', 'customer');
    })
    .leftJoin('api_shops as s', function joinShop() {
      this.on('s.id', '=', 'ap.subject_id').andOnVal('ap.subject_type', '=', 'shop');
    })
    .leftJoin('admin as ad', function joinAdmin() {
      this.on('ad.id', '=', 'ap.decided_by_id').andOnVal('ap.decided_by_type', '=', 'admin');
    })
    .leftJoin('api_staff_users as st', function joinStaff() {
      this.on('st.id', '=', 'ap.decided_by_id').andOnVal('ap.decided_by_type', '=', 'staff');
    });
  if (filter.kind) base.where('ap.subject_type', filter.kind);
  if (filter.status) base.where('ap.status', filter.status);
  const total = Number(((await base.clone().count({ n: '*' }).first()) as { n?: number } | undefined)?.n ?? 0);
  const rows = (await base
    .clone()
    .select(
      'ap.subject_type as kind',
      'ap.subject_id as id',
      'ap.status',
      'ap.reason',
      'ap.created_at as requestedAt',
      'ap.decided_at as decidedAt',
      'ap.decided_by_type as decidedByType',
      'ap.decided_by_id as decidedById',
      db.raw('COALESCE(u.user_name, s.shop_name) AS name'),
      db.raw('COALESCE(u.mobileNo, s.mobile) AS mobile'),
      db.raw('COALESCE(ad.username, st.name) AS decidedByName'),
    )
    .orderByRaw("FIELD(ap.status, 'pending') DESC")
    .orderBy('ap.id', 'desc')
    .offset(offset)
    .limit(limit)) as Record<string, unknown>[];
  return {
    total,
    rows: rows.map((r) => ({
      ...r,
      decidedBy:
        r.decidedByType === null || r.decidedByType === undefined
          ? null
          : {
              type: r.decidedByType,
              id: r.decidedById,
              name:
                (r.decidedByName as string | null) ??
                (r.decidedByType === 'system' ? 'Automatic (approval not required)' : null),
            },
      decidedByType: undefined,
      decidedById: undefined,
      decidedByName: undefined,
    })),
  };
}

/** Approve or reject a customer account (shops are activated on the Shops screen). */
export async function decideCustomer(
  actor: Principal,
  userId: number,
  decision: 'approve' | 'reject',
  reason: string | null,
) {
  const result = await withTransaction(
    async (trx) => {
      const user = await trx('users').where('id', userId).first();
      if (!user) throw notFound('Customer not found');
      const before = await findApproval('customer', userId, trx);
      const status: ApprovalStatus = decision === 'approve' ? 'approved' : 'rejected';
      await recordApproval(trx, 'customer', userId, status, { type: actor.type, id: actor.id }, reason);
      if (status === 'rejected') {
        // a rejected customer is signed out everywhere
        await trx('api_refresh_tokens')
          .where({ subject_type: 'customer', subject_id: String(userId) })
          .whereNull('revoked_at')
          .update({ revoked_at: currentDateTime() });
      }
      await auditRepository.record(
        {
          actorType: actor.type,
          actorId: actor.id,
          action: `account.customer.${decision}`,
          entityType: 'users',
          entityId: userId,
          before: { status: before?.status ?? 'approved' },
          after: { status, reason },
        },
        trx,
      );
      return { id: userId, status };
    },
    { label: `account.customer.${decision}` },
  );
  logActivity({ action: `account.customer.${decision}`, entity: { type: 'users', id: userId }, details: result });
  return result;
}

/** Approval state of many customers at once (customer list). */
export async function approvalsOf(kind: SubjectKind, ids: number[]) {
  if (!ids.length) return new Map<number, ApprovalRow>();
  const rows = await db<ApprovalRow>('api_account_approvals').where('subject_type', kind).whereIn('subject_id', ids);
  return new Map(rows.map((r) => [r.subject_id, r]));
}
