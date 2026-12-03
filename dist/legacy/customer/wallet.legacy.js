import { walletLimiter } from '../../middleware/rate-limit.js';
import { Router } from 'express';
import { AppError } from '../../common/errors.js';
import { legacyMoney } from '../../common/money.js';
import { sendLegacy } from '../../common/response.js';
import { singleFile, storeUpload, uploadError } from '../../common/uploads.js';
import { env } from '../../config/env.js';
import { bankAccountsRepository, usersRepository } from '../../db/repositories/identity.repository.js';
import { upiAccountsRepository } from '../../db/repositories/wallet.repository.js';
import { addBankAccount, createDepositRequest, getProfile, listTransactions, requestWithdrawal, updateBankAccount, updateProfile, } from '../../modules/wallet/wallet.service.js';
/**
 * PHP Auth controller: profile, transactions, bank account, deposit and
 * withdrawal requests. Same fields, messages and value formats as PHP, with
 * these hardenings (see docs/PHP_VS_NODE_CHANGES.md §5):
 *  - uploads are checked by content, not only by extension;
 *  - deposit / withdrawal amounts must be positive numbers;
 *  - bank account endpoints require a user id;
 *  - optional balance check on withdrawal requests (FIX_WITHDRAW_BALANCE_CHECK, D8).
 */
export const legacyWalletRouter = Router();
const field = (req, name) => {
    const value = req.body?.[name];
    return value === undefined || value === null ? '' : String(value).trim();
};
const userIdOf = (req) => {
    const id = Number(field(req, 'user_id'));
    return Number.isInteger(id) && id > 0 ? id : null;
};
/** PHP number_format($n, 2): thousands separated by commas ("8,200.00"). */
export function phpNumberFormat(value) {
    const [whole = '0', fraction = '00'] = legacyMoney(value).toFixed(2).split('.');
    const negative = whole.startsWith('-');
    const digits = negative ? whole.slice(1) : whole;
    return `${negative ? '-' : ''}${digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction}`;
}
/** PHP base_url('uploads/users/' . $file) — no encoding, empty file -> folder URL. */
const legacyUploadUrl = (folder, file) => `${env.UPLOAD_PUBLIC_BASE_URL.replace(/\/+$/, '')}/${folder}/${file}`;
/** CodeIgniter upload library messages (shown to users by the app). */
const CI_TYPE_ERROR = 'The filetype you are attempting to upload is not allowed.';
const CI_SIZE_ERROR = 'The file you are attempting to upload is larger than the permitted size.';
/** Runs the multipart parser and turns its errors into PHP-style failures. */
const multipart = (fieldName) => (req, res, next) => {
    singleFile(fieldName)(req, res, (error) => {
        if (!error)
            return next();
        const mapped = uploadError(error);
        if (mapped)
            return sendLegacy(res, {
                status: '0',
                message: mapped.code === 'FILE_TOO_LARGE' ? CI_SIZE_ERROR : CI_TYPE_ERROR,
            });
        next(error);
    });
};
async function storeOrFail(res, file, folder, prefix, allowed) {
    try {
        return (await storeUpload(file, folder, prefix, allowed)).fileName;
    }
    catch (error) {
        if (error instanceof AppError && error.code === 'INVALID_FILE') {
            sendLegacy(res, { status: '0', message: CI_TYPE_ERROR });
            return null;
        }
        throw error;
    }
}
// PHP get_profile (POST user_id)
legacyWalletRouter.all('/get_profile', async (req, res) => {
    const userId = userIdOf(req);
    if (!field(req, 'user_id'))
        return sendLegacy(res, { status: '0', message: 'User ID is required' });
    const profile = userId ? await getProfile(userId) : null;
    if (!profile)
        return sendLegacy(res, { status: '0', message: 'No user found' });
    const { user } = profile;
    sendLegacy(res, {
        status: '1',
        message: 'Profile fetched successfully',
        user_id: String(user.id),
        name: user.user_name,
        wallet: user.wallet ?? 0,
        profileImage: legacyUploadUrl(env.UPLOAD_DIR_USERS, user.profileImage ?? env.DEFAULT_PROFILE_IMAGE),
        balance: user.amount ?? '0.00',
        totalWithdrawal: phpNumberFormat(profile.totalWithdrawn),
        todayWithdrawal: phpNumberFormat(profile.todayWithdrawn),
    });
});
// PHP edit_profile (multipart: user_id, name, profileImage?)
legacyWalletRouter.all('/edit_profile', multipart('profileImage'), async (req, res) => {
    const userId = userIdOf(req);
    const name = field(req, 'name');
    if (!field(req, 'user_id') || !name)
        return sendLegacy(res, { status: '0', message: 'Missing required fields' });
    let image;
    if (req.file) {
        // PHP allowed jpg|jpeg|png|gif for profile images.
        const stored = await storeOrFail(res, req.file, env.UPLOAD_DIR_USERS, 'user_', ['jpg', 'jpeg', 'png', 'gif']);
        if (!stored)
            return;
        image = stored;
    }
    if (userId)
        await updateProfile(userId, name, image);
    // PHP reported success even when no row matched (CodeIgniter update() returns true).
    sendLegacy(res, { status: '1', message: 'Profile updated successfully' });
});
// PHP get_transactions (POST user_id)
legacyWalletRouter.all('/get_transactions', async (req, res) => {
    const userId = userIdOf(req);
    if (!field(req, 'user_id'))
        return sendLegacy(res, { status: '0', message: 'User ID is required' });
    const { rows } = userId ? await listTransactions(userId, { offset: 0, limit: 100000 }) : { rows: [] };
    if (!rows.length)
        return sendLegacy(res, { status: '0', message: 'No transactions found for this user' });
    sendLegacy(res, {
        status: '1',
        message: 'Successfully fetched transactions',
        // PHP had no ORDER BY: rows came back in insertion (id) order.
        transaction_list: [...rows].reverse().map((t) => ({
            id: String(t.id),
            transaction_id: t.transaction_id,
            transaction_type: t.transaction_type,
            amount: String(t.amount),
            date: t.date,
            status: t.status,
        })),
    });
});
// PHP add_bankaccount / update_bankaccount / get_bank_details
const bankFields = (req) => ({
    name_in_book: field(req, 'nameInBook'),
    account_no: field(req, 'accountNo'),
    ifsc_code: field(req, 'codeIFSC'),
    upi_address: field(req, 'addressUPI'),
    email_id: field(req, 'emailId'),
});
legacyWalletRouter.all('/add_bankaccount', async (req, res) => {
    const userId = userIdOf(req);
    if (!userId)
        return sendLegacy(res, { status: '0', message: 'Failed to add bank account' });
    try {
        await addBankAccount(userId, bankFields(req));
    }
    catch (error) {
        if (error instanceof AppError && error.code === 'BANK_ACCOUNT_EXISTS') {
            return sendLegacy(res, { status: '0', message: 'Bank account already exists for this user' });
        }
        throw error;
    }
    sendLegacy(res, { status: '1', message: 'Successfully added bank account' });
});
legacyWalletRouter.all('/update_bankaccount', async (req, res) => {
    const userId = userIdOf(req);
    if (!userId)
        return sendLegacy(res, { status: '0', message: 'Failed to update bank account' });
    await updateBankAccount(userId, bankFields(req));
    sendLegacy(res, { status: '1', message: 'Successfully updated bank account' });
});
legacyWalletRouter.all('/get_bank_details', async (req, res) => {
    const userId = userIdOf(req);
    if (!field(req, 'user_id'))
        return sendLegacy(res, { status: '0', message: 'User ID is required' });
    const bank = userId ? await bankAccountsRepository.findByUserId(userId) : undefined;
    if (!bank)
        return sendLegacy(res, { status: '0', message: 'No bank details found' });
    sendLegacy(res, {
        status: '1',
        message: 'Bank details fetched successfully',
        data: {
            name_in_book: bank.name_in_book,
            account_no: bank.account_no,
            ifsc_code: bank.ifsc_code,
            upi_address: bank.upi_address,
            email_id: bank.email_id ?? '',
        },
    });
});
// PHP recharge_request (multipart: user_id, name, amount, transactionId, account_id, payment_proof?)
legacyWalletRouter.all('/recharge_request', multipart('payment_proof'), walletLimiter, async (req, res) => {
    const userId = userIdOf(req);
    const name = field(req, 'name');
    const amount = field(req, 'amount');
    const upiTransactionId = field(req, 'transactionId');
    const accountId = Number(field(req, 'account_id'));
    if (!field(req, 'user_id') || !name || !amount || !upiTransactionId || !field(req, 'account_id')) {
        return sendLegacy(res, { status: '0', message: 'Missing required fields' });
    }
    if (!/^\d+(\.\d{1,2})?$/.test(amount) || !legacyMoney(amount).greaterThan(0)) {
        return sendLegacy(res, { status: '0', message: 'Invalid amount' });
    }
    if (!userId || !(await usersRepository.findById(userId)))
        return sendLegacy(res, { status: '0', message: 'User not found' });
    if (!Number.isInteger(accountId) || !(await upiAccountsRepository.list()).some((a) => a.id === accountId)) {
        // PHP stored any account_id; an unknown one is refused so the admin knows where the money went.
        return sendLegacy(res, { status: '0', message: 'Invalid account' });
    }
    let proof = '';
    if (req.file) {
        // PHP allowed jpg|jpeg|png|gif|pdf for payment proofs.
        const stored = await storeOrFail(res, req.file, env.UPLOAD_DIR_PAYMENT_PROOFS, 'proof_', [
            'jpg',
            'jpeg',
            'png',
            'gif',
            'pdf',
        ]);
        if (!stored)
            return;
        proof = stored;
    }
    try {
        await createDepositRequest({ userId, name, amount, upiTransactionId, accountId, proofFile: proof });
    }
    catch (error) {
        if (error instanceof AppError && (error.code === 'ACCOUNT_PENDING' || error.code === 'ACCOUNT_REJECTED'))
            return sendLegacy(res, { status: '0', message: error.message });
        if (error instanceof AppError && error.code === 'DUPLICATE_TRANSACTION_ID') {
            return sendLegacy(res, { status: '0', message: 'This transaction ID has already been used.' });
        }
        throw error;
    }
    sendLegacy(res, { status: '1', message: 'Recharge verification in process' });
});
// PHP withdraw_request (POST user_id, amount)
legacyWalletRouter.all('/withdraw_request', walletLimiter, async (req, res) => {
    const userId = userIdOf(req);
    const amountText = field(req, 'amount');
    const amount = legacyMoney(amountText);
    if (!field(req, 'user_id') || !amountText || amountText === '0') {
        return sendLegacy(res, { status: 'error', message: 'User ID and amount are required' });
    }
    if (!/^\d+(\.\d+)?$/.test(amountText) || !amount.greaterThan(0) || !userId) {
        return sendLegacy(res, { status: 'error', message: 'Invalid amount' });
    }
    let txn;
    try {
        txn = await requestWithdrawal(userId, amount, env.FIX_WITHDRAW_BALANCE_CHECK);
    }
    catch (error) {
        if (error instanceof AppError && (error.code === 'ACCOUNT_PENDING' || error.code === 'ACCOUNT_REJECTED'))
            return sendLegacy(res, { status: '0', message: error.message });
        if (error instanceof AppError && error.code === 'PENDING_WITHDRAWAL') {
            return sendLegacy(res, { status: '0', message: 'You already have a pending withdrawal request' });
        }
        if (error instanceof AppError && error.code === 'INSUFFICIENT_BALANCE') {
            return sendLegacy(res, { status: '0', message: 'Insufficient balance' });
        }
        if (error instanceof AppError && error.statusCode === 404) {
            return sendLegacy(res, { status: 'error', message: 'Failed to process withdrawal request' });
        }
        throw error;
    }
    sendLegacy(res, { status: 'success', message: 'Withdrawal request received', transaction_id: txn.transactionId });
});
//# sourceMappingURL=wallet.legacy.js.map