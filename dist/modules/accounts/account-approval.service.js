import { AppError, notFound } from '../../common/errors.js';
import { currentDateTime } from '../../common/time.js';
import { env } from '../../config/env.js';
import { db } from '../../db/knex.js';
import { auditRepository } from '../../db/repositories/system.repository.js';
import { withTransaction } from '../../db/transaction.js';
import { logActivity } from '../../logging/activity.js';
export function findApproval(kind, id, exec = db) {
    return exec('api_account_approvals').where({ subject_type: kind, subject_id: id }).first();
}
/** Records the state of an account (insert or update), with the approver. */
export async function recordApproval(exec, kind, id, status, by, reason = null) {
    const now = currentDateTime();
    const decided = status === 'pending'
        ? { decided_by_type: null, decided_by_id: null, decided_at: null }
        : { decided_by_type: by?.type ?? 'system', decided_by_id: by ? String(by.id) : null, decided_at: now };
    const existing = await findApproval(kind, id, exec);
    if (existing) {
        await exec('api_account_approvals')
            .where('id', existing.id)
            .update({ status, reason, ...decided });
    }
    else {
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
export function recordCustomerSignup(exec, userId) {
    return env.CUSTOMER_APPROVAL_REQUIRED
        ? recordApproval(exec, 'customer', userId, 'pending', null)
        : recordApproval(exec, 'customer', userId, 'approved', { type: 'system', id: 'approval-not-required' });
}
const MESSAGES = {
    pending: 'Your account is waiting for approval',
    rejected: 'Your account was not approved. Please contact support',
};
/** The state that decides whether a customer may sign in and use the app. */
export async function customerApprovalStatus(userId, exec = db) {
    const row = await findApproval('customer', userId, exec);
    return row?.status ?? 'approved'; // no row: account from before approvals started (D16)
}
/** Refuses a customer whose account is not approved (sign-in, refresh, purchases, deposits, withdrawals). */
export async function assertCustomerApproved(userId, exec = db) {
    const status = await customerApprovalStatus(userId, exec);
    if (status === 'approved')
        return;
    throw new AppError(403, status === 'pending' ? 'ACCOUNT_PENDING' : 'ACCOUNT_REJECTED', MESSAGES[status]);
}
// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------
export async function listApprovals(filter, offset, limit) {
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
    if (filter.kind)
        base.where('ap.subject_type', filter.kind);
    if (filter.status)
        base.where('ap.status', filter.status);
    const total = Number((await base.clone().count({ n: '*' }).first())?.n ?? 0);
    const rows = (await base
        .clone()
        .select('ap.subject_type as kind', 'ap.subject_id as id', 'ap.status', 'ap.reason', 'ap.created_at as requestedAt', 'ap.decided_at as decidedAt', 'ap.decided_by_type as decidedByType', 'ap.decided_by_id as decidedById', db.raw('COALESCE(u.user_name, s.shop_name) AS name'), db.raw('COALESCE(u.mobileNo, s.mobile) AS mobile'), db.raw('COALESCE(ad.username, st.name) AS decidedByName'))
        .orderByRaw("FIELD(ap.status, 'pending') DESC")
        .orderBy('ap.id', 'desc')
        .offset(offset)
        .limit(limit));
    return {
        total,
        rows: rows.map((r) => ({
            ...r,
            decidedBy: r.decidedByType === null || r.decidedByType === undefined
                ? null
                : {
                    type: r.decidedByType,
                    id: r.decidedById,
                    name: r.decidedByName ??
                        (r.decidedByType === 'system' ? 'Automatic (approval not required)' : null),
                },
            decidedByType: undefined,
            decidedById: undefined,
            decidedByName: undefined,
        })),
    };
}
/** Approve or reject a customer account (shops are activated on the Shops screen). */
export async function decideCustomer(actor, userId, decision, reason) {
    const result = await withTransaction(async (trx) => {
        const user = await trx('users').where('id', userId).first();
        if (!user)
            throw notFound('Customer not found');
        const before = await findApproval('customer', userId, trx);
        const status = decision === 'approve' ? 'approved' : 'rejected';
        await recordApproval(trx, 'customer', userId, status, { type: actor.type, id: actor.id }, reason);
        if (status === 'rejected') {
            // a rejected customer is signed out everywhere
            await trx('api_refresh_tokens')
                .where({ subject_type: 'customer', subject_id: String(userId) })
                .whereNull('revoked_at')
                .update({ revoked_at: currentDateTime() });
        }
        await auditRepository.record({
            actorType: actor.type,
            actorId: actor.id,
            action: `account.customer.${decision}`,
            entityType: 'users',
            entityId: userId,
            before: { status: before?.status ?? 'approved' },
            after: { status, reason },
        }, trx);
        return { id: userId, status };
    }, { label: `account.customer.${decision}` });
    logActivity({ action: `account.customer.${decision}`, entity: { type: 'users', id: userId }, details: result });
    return result;
}
/** Approval state of many customers at once (customer list). */
export async function approvalsOf(kind, ids) {
    if (!ids.length)
        return new Map();
    const rows = await db('api_account_approvals').where('subject_type', kind).whereIn('subject_id', ids);
    return new Map(rows.map((r) => [r.subject_id, r]));
}
//# sourceMappingURL=account-approval.service.js.map