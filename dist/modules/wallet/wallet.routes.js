import { createReadStream } from 'node:fs';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { AppError, forbidden, notFound, validationFailed } from '../../common/errors.js';
import { legacyMoney, money } from '../../common/money.js';
import { pageMeta, paginationQuery, toOffset } from '../../common/pagination.js';
import { sendCreated, sendOk } from '../../common/response.js';
import { currentDateTime } from '../../common/time.js';
import { singleFile, storeUpload } from '../../common/uploads.js';
import { validate } from '../../common/validate.js';
import { env } from '../../config/env.js';
import { db } from '../../db/knex.js';
import { bankAccountsRepository } from '../../db/repositories/identity.repository.js';
import { ErrorResponse, registry } from '../../docs/openapi.js';
import { walletLimiter } from '../../middleware/rate-limit.js';
import { authenticate, principalOf, requireRole } from '../../middleware/auth.js';
import { accessOfRequest, adminArea } from '../access/guard.js';
import { uploadUrl } from '../content/content.service.js';
import { withIdempotency } from '../orders/idempotency.js';
import { listPaymentAccountsWithUsage } from './payment-accounts.service.js';
import { bankAccountsOf, customerHistory, decisionsOf, upiAccountsOf } from './wallet-decisions.js';
import { addBankAccount, assertWithdrawalLimits, createDepositRequest, decideDeposit, decideWithdrawal, extendDepositExpiry, getProfile, listDeposits, listTransactions, listWithdrawals, requestWithdrawal, updateBankAccount, updateProfile, } from './wallet.service.js';
/** /api/v1/me (customer) and /api/v1/admin/{deposits,withdrawals} (admin). */
const amountString = z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,2})?$/, 'Amount must be a number with at most 2 decimals');
const profilePatch = z.object({ name: z.string().trim().min(2).max(100) }).openapi('ProfileUpdate');
const bankBody = z
    .object({
    accountHolderName: z.string().trim().min(2).max(100),
    accountNumber: z.string().regex(/^\d{9,17}$/, 'Account number has 9-17 digits'),
    ifsc: z
        .string()
        .trim()
        .transform((v) => v.toUpperCase())
        .pipe(z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Invalid IFSC code')),
    upiId: z
        .string()
        .trim()
        .regex(/^[\w.-]{2,}@[a-zA-Z]{2,}$/, 'Invalid UPI id'),
    email: z.email(),
})
    .openapi('BankAccount');
const depositFields = z
    .object({
    amount: amountString,
    payerName: z.string().trim().min(2).max(100),
    upiTransactionId: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9._-]{6,64}$/, '6-64 letters, digits, ".", "_" or "-"'),
    accountId: z.coerce.number().int().positive(),
})
    .openapi('DepositRequest');
const withdrawalBody = z.object({ amount: amountString }).openapi('WithdrawalRequest');
const transactionQuery = paginationQuery.extend({
    type: z.enum(['Ticket Purchase', 'Withdrawal', 'Recharge']).optional(),
    status: z.enum(['Completed', 'Pending', 'Failed']).optional(),
});
const idParam = z.object({ id: z.coerce.number().int().positive() });
const dateQ = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');
const historyQuery = z.object({
    from: dateQ.optional().openapi({ description: 'First day; default 89 days before `to`' }),
    to: dateQ.optional().openapi({ description: 'Last day; default today' }),
});
const depositDecision = z.object({ decision: z.enum(['accept', 'reject']) }).openapi('DepositDecision');
const withdrawalDecision = z
    .object({
    decision: z.enum(['complete', 'fail']),
    /** owner 2026-12-14: how it was paid (method and reference); required to mark paid, optional reason to fail */
    note: z.string().trim().max(200).optional(),
})
    .superRefine((v, ctx) => {
    if (v.decision === 'complete' && (v.note ?? '').length < 3) {
        ctx.addIssue({
            code: 'custom',
            path: ['note'],
            message: 'Say how the withdrawal was paid (for example "UPI · ref 412345678901")',
        });
    }
})
    .openapi('WithdrawalDecision');
const depositStatusName = (s, expiresAt) => s === 1 ? 'accepted' : s === 2 ? 'rejected' : expiresAt && expiresAt <= currentDateTime() ? 'expired' : 'pending';
const adminDepositQuery = paginationQuery.extend({
    status: z.enum(['pending', 'accepted', 'rejected', 'expired']).optional(),
});
const adminWithdrawalQuery = paginationQuery.extend({ status: z.enum(['Pending', 'Completed', 'Failed']).optional() });
const depositExpiry = z
    .object({
    expiresAt: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
        .refine((value) => DateTime.fromSQL(value, { zone: 'Asia/Kolkata' }).isValid, 'Invalid expiry date/time'),
})
    .openapi('DepositExpiry');
// ---------------------------------------------------------------------------
// OpenAPI
// ---------------------------------------------------------------------------
const json = (schema) => ({ content: { 'application/json': { schema } } });
const multipartBody = (schema) => ({ content: { 'multipart/form-data': { schema } } });
const secured = { security: [{ bearerAuth: [] }] };
const err = (code, description) => ({ [code]: { description, ...json(ErrorResponse) } });
const paths = [
    ['/api/v1/me', 'get', 'Me', 'My profile and balances', {}],
    [
        '/api/v1/me',
        'patch',
        'Me',
        'Update my name and profile picture (multipart: name, profileImage?)',
        { body: multipartBody(profilePatch.extend({ profileImage: z.string().optional().openapi({ format: 'binary' }) })) },
    ],
    ['/api/v1/me/transactions', 'get', 'Me', 'My transactions', { query: transactionQuery }],
    ['/api/v1/me/bank-account', 'get', 'Me', 'My payout bank account', {}],
    ['/api/v1/me/bank-account', 'put', 'Me', 'Create or update my payout bank account', { body: json(bankBody) }],
    ['/api/v1/me/deposits', 'get', 'Wallet', 'My deposit requests', { query: paginationQuery }],
    [
        '/api/v1/me/deposits',
        'post',
        'Wallet',
        'Submit a deposit (UPI payment proof, multipart)',
        { body: multipartBody(depositFields.extend({ proof: z.string().openapi({ format: 'binary' }) })) },
    ],
    ['/api/v1/me/withdrawals', 'get', 'Wallet', 'My withdrawal requests', { query: paginationQuery }],
    [
        '/api/v1/me/history',
        'get',
        'Wallet',
        'My account history: approval, deposits and withdrawals with who decided, and every transaction (newest first)',
        { query: historyQuery },
    ],
    [
        '/api/v1/admin/customers/{id}/history',
        'get',
        'Admin: wallet',
        "A customer's account history: approval, deposits and withdrawals with who decided, and every transaction",
        { params: idParam, query: historyQuery },
    ],
    [
        '/api/v1/me/withdrawals',
        'post',
        'Wallet',
        'Request a withdrawal (Idempotency-Key header required)',
        { body: json(withdrawalBody) },
    ],
    ['/api/v1/admin/deposits', 'get', 'Admin: wallet', 'Deposit requests', { query: adminDepositQuery }],
    [
        '/api/v1/admin/deposits/{id}',
        'put',
        'Admin: wallet',
        'Accept (credits the stored amount) or reject a pending deposit',
        { params: idParam, body: json(depositDecision) },
    ],
    [
        '/api/v1/admin/deposits/{id}/expiry',
        'patch',
        'Admin: wallet',
        'Extend or override a pending deposit expiry (super admin only)',
        { params: idParam, body: json(depositExpiry) },
    ],
    [
        '/api/v1/admin/deposits/{id}/proof',
        'get',
        'Admin: wallet',
        'Download the payment proof of a deposit',
        { params: idParam },
    ],
    ['/api/v1/admin/withdrawals', 'get', 'Admin: wallet', 'Withdrawal requests', { query: adminWithdrawalQuery }],
    [
        '/api/v1/admin/withdrawals/{id}',
        'put',
        'Admin: wallet',
        'Complete (deducts winnings first, then wallet) or fail a pending withdrawal',
        { params: idParam, body: json(withdrawalDecision) },
    ],
];
for (const [path, method, tag, summary, request] of paths) {
    registry.registerPath({
        method,
        path,
        tags: [tag],
        summary,
        ...secured,
        request,
        responses: {
            200: { description: 'OK' },
            ...err(401, 'Not authenticated'),
            ...err(409, 'Conflict (see error.code)'),
            ...err(422, 'Validation failed'),
        },
    });
}
// ---------------------------------------------------------------------------
// Customer: /me
// ---------------------------------------------------------------------------
export const walletRouter = Router();
walletRouter.use('/me', authenticate, requireRole('customer'));
walletRouter.get('/me', async (req, res) => {
    const profile = await getProfile(principalOf(req).id);
    if (!profile)
        throw notFound('User not found');
    const { user } = profile;
    const wallet = legacyMoney(user.wallet);
    const winnings = legacyMoney(user.amount);
    sendOk(res, {
        id: user.id,
        name: user.user_name,
        mobile: user.mobileNo,
        agentId: user.agent_id || null,
        /** owner 2026-12-11: the agent the customer joined with (referral code), for the app dashboard */
        agent: profile.agent ? { id: profile.agent.id, name: profile.agent.name } : null,
        profileImageUrl: user.profileImage ? uploadUrl(env.UPLOAD_DIR_USERS, user.profileImage) : null,
        balances: {
            wallet: wallet.toFixed(2),
            winnings: winnings.toFixed(2),
            withdrawable: wallet.plus(winnings).toFixed(2),
        },
        withdrawals: {
            total: legacyMoney(profile.totalWithdrawn).toFixed(2),
            today: legacyMoney(profile.todayWithdrawn).toFixed(2),
        },
    });
});
walletRouter.patch('/me', singleFile('profileImage'), async (req, res) => {
    const userId = principalOf(req).id;
    const { name } = validate(profilePatch, req.body);
    const image = req.file
        ? (await storeUpload(req.file, env.UPLOAD_DIR_USERS, 'user_', env.UPLOAD_ALLOWED_IMAGE_TYPES)).fileName
        : undefined;
    await updateProfile(userId, name, image);
    sendOk(res, { name, profileImageUrl: image ? uploadUrl(env.UPLOAD_DIR_USERS, image) : undefined });
});
walletRouter.get('/me/transactions', async (req, res) => {
    const query = validate(transactionQuery, req.query);
    const { rows, total } = await listTransactions(principalOf(req).id, {
        ...toOffset(query),
        type: query.type,
        status: query.status,
    });
    sendOk(res, rows.map((t) => ({
        id: t.id,
        reference: t.transaction_id,
        type: t.transaction_type,
        amount: t.amount,
        status: t.status,
        date: t.date,
    })), pageMeta(query, total));
});
walletRouter.get('/me/bank-account', async (req, res) => {
    const bank = await bankAccountsRepository.findByUserId(principalOf(req).id);
    sendOk(res, bank
        ? {
            accountHolderName: bank.name_in_book,
            accountNumberMasked: `****${bank.account_no.slice(-4)}`,
            ifsc: bank.ifsc_code,
            upiId: bank.upi_address,
            email: bank.email_id,
        }
        : null);
});
walletRouter.put('/me/bank-account', async (req, res) => {
    const userId = principalOf(req).id;
    const body = validate(bankBody, req.body);
    const details = {
        name_in_book: body.accountHolderName,
        account_no: body.accountNumber,
        ifsc_code: body.ifsc,
        upi_address: body.upiId,
        email_id: body.email,
    };
    const existing = await bankAccountsRepository.findByUserId(userId);
    if (existing)
        await updateBankAccount(userId, details);
    else
        await addBankAccount(userId, details);
    sendOk(res, { saved: true, created: !existing });
});
// approvals plan §3 (W3): one history of the account
walletRouter.get('/me/history', async (req, res) => {
    const q = validate(historyQuery, req.query);
    sendOk(res, await customerHistory(principalOf(req).id, q.from, q.to));
});
walletRouter.get('/me/deposits', async (req, res) => {
    const page = validate(paginationQuery, req.query);
    const [rows, total] = await listDeposits({ userId: principalOf(req).id, ...toOffset(page) });
    const [decisions, upi] = await Promise.all([
        decisionsOf('deposit', rows.map((r) => r.id)),
        upiAccountsOf(rows.map((r) => Number(r.account_id))),
    ]);
    sendOk(res, rows.map((r) => ({
        paidTo: upi.get(Number(r.account_id)) ?? null,
        decidedAt: decisions.get(r.id)?.decidedAt ?? null,
        decidedBy: decisions.get(r.id)?.decidedBy.name ?? null,
        id: r.id,
        amount: legacyMoney(r.amount).toFixed(2),
        upiTransactionId: r.transactionId,
        accountId: r.account_id,
        status: depositStatusName(r.status, r.expires_at),
        createdAt: r.created_at,
        expiresAt: r.expires_at,
    })), pageMeta(page, Number(total?.n ?? 0)));
});
walletRouter.post('/me/deposits', walletLimiter, singleFile('proof'), async (req, res) => {
    const userId = principalOf(req).id;
    const body = validate(depositFields, req.body);
    const amount = money(body.amount);
    if (amount.lessThan(env.DEPOSIT_MIN_AMOUNT) || amount.greaterThan(env.DEPOSIT_MAX_AMOUNT)) {
        throw validationFailed([
            { path: 'amount', message: `Amount must be between ${env.DEPOSIT_MIN_AMOUNT} and ${env.DEPOSIT_MAX_AMOUNT}` },
        ]);
    }
    if (!req.file)
        throw validationFailed([{ path: 'proof', message: 'A payment screenshot is required' }]);
    const account = (await listPaymentAccountsWithUsage()).find((a) => a.id === body.accountId);
    if (!account)
        throw validationFailed([{ path: 'accountId', message: 'Unknown payment account' }]);
    if (account.enabled !== 1 || account.limitReached || amount.greaterThan(account.remainingToday)) {
        throw validationFailed([
            { path: 'accountId', message: 'This payment account is disabled or has insufficient daily limit remaining.' },
        ]);
    }
    const proof = await storeUpload(req.file, env.UPLOAD_DIR_PAYMENT_PROOFS, 'proof_', env.UPLOAD_ALLOWED_PROOF_TYPES);
    const id = await createDepositRequest({
        userId,
        name: body.payerName,
        amount: amount.toFixed(2),
        upiTransactionId: body.upiTransactionId,
        accountId: body.accountId,
        proofFile: proof.fileName,
    });
    sendCreated(res, { id, status: 'pending', amount: amount.toFixed(2) });
});
walletRouter.get('/me/withdrawals', async (req, res) => {
    const page = validate(paginationQuery, req.query);
    const [rows, total] = await listWithdrawals({ userId: principalOf(req).id, ...toOffset(page) });
    const decisions = await decisionsOf('withdrawal', rows.map((t) => t.id));
    sendOk(res, rows.map((t) => ({
        id: t.id,
        reference: t.transaction_id,
        amount: t.amount,
        status: t.status,
        date: t.date,
        decidedAt: decisions.get(t.id)?.decidedAt ?? null,
        decidedBy: decisions.get(t.id)?.decidedBy.name ?? null,
    })), pageMeta(page, Number(total?.n ?? 0)));
});
walletRouter.post('/me/withdrawals', walletLimiter, async (req, res) => {
    const userId = principalOf(req).id;
    const body = validate(withdrawalBody, req.body);
    const result = await withIdempotency({ subjectType: 'customer', subjectId: userId, endpoint: 'me.withdrawals' }, req.get('idempotency-key'), body, async () => {
        const amount = money(body.amount);
        assertWithdrawalLimits(amount);
        if (!(await bankAccountsRepository.findByUserId(userId))) {
            throw new AppError(409, 'NO_BANK_ACCOUNT', 'Add a bank account before requesting a withdrawal');
        }
        const txn = await requestWithdrawal(userId, amount, true);
        return {
            status: 201,
            body: {
                success: true,
                data: { id: txn.id, reference: txn.transactionId, amount: amount.toFixed(2), status: 'Pending' },
            },
        };
    });
    res.status(result.status).setHeader('Idempotent-Replayed', String(result.replayed)).json(result.body);
});
// ---------------------------------------------------------------------------
// Admin: deposits and withdrawals
// ---------------------------------------------------------------------------
walletRouter.use('/admin/deposits', ...adminArea);
walletRouter.use('/admin/withdrawals', ...adminArea);
walletRouter.get('/admin/deposits', async (req, res) => {
    const query = validate(adminDepositQuery, req.query);
    const [rows, total] = await listDeposits({
        status: query.status,
        ...toOffset(query),
    });
    const [decisions, upi] = await Promise.all([
        decisionsOf('deposit', rows.map((r) => r.id)),
        upiAccountsOf(rows.map((r) => Number(r.account_id))),
    ]);
    sendOk(res, rows.map((r) => ({
        // approvals plan §3: the account credited and who decided
        creditedTo: { upiAccount: upi.get(Number(r.account_id)) ?? null, wallet: 'customer wallet' },
        decision: decisions.get(r.id) ?? (r.status === 0 ? null : { note: 'Decided in the old panel' }),
        id: r.id,
        userId: r.user_id,
        customerName: r.user_name,
        payerName: r.name,
        amount: r.amount,
        upiTransactionId: r.transactionId,
        accountId: r.account_id,
        hasProof: Boolean(r.payment_proof),
        status: depositStatusName(r.status, r.expires_at),
        createdAt: r.created_at,
        expiresAt: r.expires_at,
    })), pageMeta(query, Number(total?.n ?? 0)));
});
walletRouter.put('/admin/deposits/:id', async (req, res) => {
    const { id } = validate(idParam, req.params);
    const { decision } = validate(depositDecision, req.body);
    sendOk(res, await decideDeposit(id, decision, principalOf(req)));
});
walletRouter.patch('/admin/deposits/:id/expiry', async (req, res) => {
    if (!accessOfRequest(req).roles.some((role) => role.key === 'super_admin')) {
        throw forbidden('Only a super admin can change deposit expiry.');
    }
    const { id } = validate(idParam, req.params);
    const { expiresAt } = validate(depositExpiry, req.body);
    sendOk(res, await extendDepositExpiry(id, expiresAt, principalOf(req)));
});
/** Payment proofs are private (PHP served them publicly from /uploads/payment_proofs). */
walletRouter.get('/admin/deposits/:id/proof', async (req, res) => {
    const { id } = validate(idParam, req.params);
    const request = await db('recharge_request').select('payment_proof').where('id', id).first();
    if (!request?.payment_proof)
        throw notFound('No payment proof for this deposit');
    const file = path.resolve(env.UPLOAD_ROOT, env.UPLOAD_DIR_PAYMENT_PROOFS, path.basename(request.payment_proof));
    try {
        await access(file);
    }
    catch {
        throw notFound('Payment proof file is missing on the server');
    }
    res.type(path.extname(file) || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${path.basename(file)}"`);
    createReadStream(file).pipe(res);
});
walletRouter.get('/admin/customers/:id/history', ...adminArea, async (req, res) => {
    const { id } = validate(idParam, req.params);
    const q = validate(historyQuery, req.query);
    sendOk(res, await customerHistory(id, q.from, q.to));
});
walletRouter.get('/admin/withdrawals', async (req, res) => {
    const query = validate(adminWithdrawalQuery, req.query);
    const [rows, total] = await listWithdrawals({ status: query.status, ...toOffset(query) });
    const [decisions, banks] = await Promise.all([
        decisionsOf('withdrawal', rows.map((t) => t.id)),
        bankAccountsOf(rows.map((t) => Number(t.user_name))),
    ]);
    sendOk(res, rows.map((t) => ({
        // approvals plan §3: the accounts debited and paid to, and who decided
        debitedFrom: 'customer winnings, then wallet',
        paidTo: banks.get(Number(t.user_name)) ?? null,
        decision: decisions.get(t.id) ?? (t.status === 'Pending' ? null : { note: 'Decided in the old panel' }),
        id: t.id,
        reference: t.transaction_id,
        userId: Number(t.user_name),
        customerName: t.customer_name,
        amount: t.amount,
        status: t.status,
        date: t.date,
    })), pageMeta(query, Number(total?.n ?? 0)));
});
walletRouter.put('/admin/withdrawals/:id', async (req, res) => {
    const { id } = validate(idParam, req.params);
    const { decision, note } = validate(withdrawalDecision, req.body);
    sendOk(res, await decideWithdrawal(id, decision, principalOf(req), note));
});
//# sourceMappingURL=wallet.routes.js.map