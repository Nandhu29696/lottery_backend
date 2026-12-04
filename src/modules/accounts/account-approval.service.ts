import type { Knex } from 'knex';
import { currentDateTime } from '../../common/time.js';
import { db } from '../../db/knex.js';

/**
 * APPROVALS_RESULTS_NOTIFICATIONS_PLAN.md §2 (L1, L2): shop accounts are activated by an
 * explicit approval, with who approved and when (api_shops.status is recorded here).
 *
 * Customers need no approval (owner decision 2026-12-03; customer approval removed
 * 2026-12-04). Customer rows written before that stay as history and are not used.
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

/** Approval state of many customers at once (customer list). */
export async function approvalsOf(kind: SubjectKind, ids: number[]) {
  if (!ids.length) return new Map<number, ApprovalRow>();
  const rows = await db<ApprovalRow>('api_account_approvals').where('subject_type', kind).whereIn('subject_id', ids);
  return new Map(rows.map((r) => [r.subject_id, r]));
}
