import { AppError, forbidden, notFound } from '../../common/errors.js';
import { pageMeta, toOffset, type Pagination } from '../../common/pagination.js';
import { currentDateTime } from '../../common/time.js';
import { approvalsRepository, type ApiApprovalRequestsRow } from '../../db/repositories/access.repository.js';
import type { KuberaNumbers } from '../../db/repositories/results.repository.js';
import { withFirstStatement, type FirstStatement } from '../../db/transaction.js';
import { logActivity } from '../../logging/activity.js';
import { audit } from '../admin/admin-common.js';
import { applyApprovedWalletChange, currentWallet } from '../admin/customers-admin.service.js';
import type { Principal } from '../auth/tokens.service.js';
import { assertCanDeclare, declareDigitResult, declareKuberaResult } from '../results/results.service.js';
import { precheckResultSource, valueOf } from '../results/result-source.service.js';
import { can, type Access } from './access.service.js';

/**
 * Super admin approval (decisions of 2026-11-17): a result declaration by a
 * manager and a wallet change by finance do not run at once — they become a
 * pending request that a person with `approvals.decide` approves (the action then
 * runs, in the same transaction that marks the request approved) or rejects.
 * People who can approve run these actions directly.
 */

export type ApprovalType = 'result.declare.digits' | 'result.declare.kubera' | 'customer.wallet_adjust';

interface DigitDeclarePayload {
  drawId: number;
  winningNumber: string;
  /** plan P3: official draw reference (official-source lotteries) */
  officialReference?: string;
}
interface KuberaDeclarePayload {
  drawId: number;
  numbers: KuberaNumbers;
  officialReference?: string;
}
interface WalletPayload {
  userId: number;
  fromWallet: string;
  toWallet: string;
  reason: string;
}

/** True when the caller's own actions run without approval. */
export const runsDirectly = (access: Access | undefined) => can(access ?? null, 'approvals.decide');

const parse = (value: unknown) => (typeof value === 'string' ? JSON.parse(value) : value);

export function approvalView(row: ApiApprovalRequestsRow) {
  return {
    id: Number(row.id),
    type: row.type as ApprovalType,
    status: row.status,
    entity: row.entity_type ? { type: row.entity_type, id: row.entity_id } : null,
    payload: parse(row.payload_json),
    reason: row.reason,
    requestedBy: { type: row.requested_by_type, id: Number(row.requested_by_id) },
    requestedAt: row.requested_at,
    decidedBy: row.decided_by_type ? { type: row.decided_by_type, id: Number(row.decided_by_id) } : null,
    decidedAt: row.decided_at,
    decisionNote: row.decision_note,
    result: parse(row.result_json) ?? null,
  };
}

async function createRequest(
  type: ApprovalType,
  entity: { type: string; id: number },
  payload: object,
  reason: string | null,
  actor: Principal,
) {
  const pendingKey = `${type}:${entity.id}`;
  let id: number;
  try {
    id = await approvalsRepository.create({
      type,
      entity_type: entity.type,
      entity_id: String(entity.id),
      payload_json: JSON.stringify(payload),
      reason,
      pending_key: pendingKey,
      requested_by_type: actor.type,
      requested_by_id: String(actor.id),
      requested_at: currentDateTime(),
    });
  } catch (error) {
    if ((error as { code?: string }).code === 'ER_DUP_ENTRY') {
      throw new AppError(409, 'APPROVAL_PENDING', 'A request for this is already waiting for approval');
    }
    throw error;
  }
  await audit(
    actor,
    'approval.request',
    { type: 'api_approval_requests', id },
    { after: { type, entity, payload, reason } },
  );
  const row = await approvalsRepository.findById(id);
  return approvalView(row!);
}

/** A manager's result declaration: checked now, declared when approved. */
export async function requestResultDeclaration(
  kind: 'digits' | 'kubera',
  drawId: number,
  value: string | KuberaNumbers,
  actor: Principal,
  officialReference?: string,
) {
  await assertCanDeclare(kind, drawId);
  // plan P3 / R5: refuse now what the approval could never declare
  await precheckResultSource(kind, drawId, valueOf(kind, value as string | Record<string, string>), officialReference);
  const reference = officialReference?.trim() || undefined;
  return kind === 'digits'
    ? createRequest(
        'result.declare.digits',
        { type: 'lotterygames', id: drawId },
        { drawId, winningNumber: value, officialReference: reference },
        null,
        actor,
      )
    : createRequest(
        'result.declare.kubera',
        { type: 'kubera_lotterygames', id: drawId },
        { drawId, numbers: value, officialReference: reference },
        null,
        actor,
      );
}

/** Finance's wallet change: records the wallet now and the wanted wallet; the difference is applied on approval. */
export async function requestWalletChange(userId: number, toWallet: string, reason: string, actor: Principal) {
  const fromWallet = await currentWallet(userId);
  return createRequest(
    'customer.wallet_adjust',
    { type: 'users', id: userId },
    { userId, fromWallet, toWallet, reason } satisfies WalletPayload,
    reason,
    actor,
  );
}

const EXECUTORS: Record<
  ApprovalType,
  (payload: never, approver: Principal, row: ApiApprovalRequestsRow) => Promise<unknown>
> = {
  'result.declare.digits': (p: DigitDeclarePayload, approver) =>
    declareDigitResult(p.drawId, p.winningNumber, approver, p.officialReference),
  'result.declare.kubera': (p: KuberaDeclarePayload, approver) =>
    declareKuberaResult(p.drawId, p.numbers, approver, p.officialReference),
  'customer.wallet_adjust': (p: WalletPayload, approver, row) =>
    applyApprovedWalletChange(
      p.userId,
      {
        fromWallet: p.fromWallet,
        toWallet: p.toWallet,
        reason: p.reason,
        approvalId: Number(row.id),
        requestedBy: `${row.requested_by_type}:${row.requested_by_id}`,
      },
      approver,
    ),
};

const alreadyDecided = () => new AppError(409, 'ALREADY_DECIDED', 'This request is no longer pending');
const isOwn = (row: ApiApprovalRequestsRow, actor: Principal) =>
  row.requested_by_type === actor.type && row.requested_by_id === String(actor.id);

/**
 * Approves and runs the request. Marking it approved is the FIRST statement of
 * the action's own transaction: both commit together, and if the action fails
 * (for example the result was declared meanwhile) the request stays pending.
 */
export async function approveRequest(id: number, approver: Principal, note: string | null) {
  const row = await approvalsRepository.findById(id);
  if (!row) throw notFound('Request not found');
  if (row.status !== 'pending') throw alreadyDecided();
  if (isOwn(row, approver)) throw forbidden('You cannot approve your own request');
  const executor = EXECUTORS[row.type as ApprovalType];
  if (!executor) throw new AppError(422, 'UNKNOWN_APPROVAL_TYPE', `Unknown request type ${row.type}`);

  const claim: FirstStatement = {
    committed: false,
    async run(trx) {
      if (!(await approvalsRepository.decide(id, 'approved', approver, currentDateTime(), note, trx))) {
        throw alreadyDecided();
      }
    },
  };
  const result = await withFirstStatement(claim, () => executor(parse(row.payload_json) as never, approver, row));
  if (!claim.committed) throw new Error(`approval ${id}: the action did not run in a transaction`);
  await approvalsRepository.setResult(id, result);
  await audit(
    approver,
    'approval.approve',
    { type: 'api_approval_requests', id },
    { after: { type: row.type, note, result } },
  );
  logActivity({
    action: 'approval.approve',
    entity: { type: 'api_approval_requests', id },
    details: { type: row.type },
  });
  return approvalView((await approvalsRepository.findById(id))!);
}

export async function rejectRequest(id: number, approver: Principal, note: string) {
  const row = await approvalsRepository.findById(id);
  if (!row) throw notFound('Request not found');
  if (!(await approvalsRepository.decide(id, 'rejected', approver, currentDateTime(), note))) throw alreadyDecided();
  await audit(approver, 'approval.reject', { type: 'api_approval_requests', id }, { after: { type: row.type, note } });
  return approvalView((await approvalsRepository.findById(id))!);
}

/** The requester withdraws their own pending request. */
export async function cancelRequest(id: number, actor: Principal) {
  const row = await approvalsRepository.findById(id);
  if (!row) throw notFound('Request not found');
  if (!isOwn(row, actor)) throw forbidden('Only the person who asked can cancel this request');
  if (!(await approvalsRepository.decide(id, 'cancelled', actor, currentDateTime(), null))) throw alreadyDecided();
  await audit(actor, 'approval.cancel', { type: 'api_approval_requests', id }, { after: { type: row.type } });
  return approvalView((await approvalsRepository.findById(id))!);
}

/** Approvers see every request; everyone else only their own. */
export async function listRequests(
  filter: { status?: string; type?: string },
  page: Pagination,
  actor: Principal,
  access: Access,
) {
  const { offset, limit } = toOffset(page);
  const [rows, total] = await approvalsRepository.list(
    { ...filter, requestedBy: runsDirectly(access) ? undefined : { type: actor.type, id: actor.id } },
    offset,
    limit,
  );
  return { requests: rows.map(approvalView), meta: pageMeta(page, total) };
}

export async function getRequest(id: number, actor: Principal, access: Access) {
  const row = await approvalsRepository.findById(id);
  if (!row || (!runsDirectly(access) && !isOwn(row, actor))) throw notFound('Request not found');
  return approvalView(row);
}
