import { mkdir, readdir, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import { currentDateTime, dateTimeIn, today } from '../common/time.js';
import { env } from '../config/env.js';
import { db } from '../db/knex.js';
/**
 * Housekeeping of Node-owned tables and a check of the shared upload folders.
 *
 * Only `api_*` rows are deleted. Upload files belong to the PHP system too, so an
 * orphaned file (no row points at it) is never deleted: it is reported, or moved
 * to UPLOAD_ROOT/_orphaned/<date>/ when UPLOAD_ORPHAN_ACTION=quarantine.
 */
const BATCH = 5000;
/** DELETE … LIMIT in batches, so a big backlog never holds long locks. */
async function deleteInBatches(table, where, bindings) {
    let total = 0;
    for (;;) {
        const [result] = (await db.raw(`DELETE FROM ?? WHERE ${where} LIMIT ${BATCH}`, [table, ...bindings]));
        total += result.affectedRows;
        if (result.affectedRows < BATCH)
            return total;
    }
}
export async function cleanupTables() {
    const now = currentDateTime();
    return {
        // OTP rows are only needed for the resend cooldown and attempt limits (minutes)
        otpCodes: await deleteInBatches('api_otp_codes', 'created_at < ?', [dateTimeIn(-7 * 86400)]),
        // revoked tokens are kept until they expire: re-use of a revoked token is how theft is detected
        refreshTokens: await deleteInBatches('api_refresh_tokens', 'expires_at < ?', [now]),
        idempotencyKeys: await deleteInBatches('api_idempotency_keys', 'expires_at < ?', [now]),
        jobRuns: await deleteInBatches('api_job_runs', 'started_at < ?', [dateTimeIn(-90 * 86400)]),
    };
}
const ignored = (name) => name.startsWith('.') || name === 'index.html' || name === env.DEFAULT_PROFILE_IMAGE;
async function referencedFiles() {
    const [users, proofs, qr, banners] = await Promise.all([
        db('users').distinct('profileImage as f').whereNot('profileImage', ''),
        db('recharge_request').distinct('payment_proof as f').whereNotNull('payment_proof').whereNot('payment_proof', ''),
        db('upi_details').distinct('upi_qr_code as f').whereNot('upi_qr_code', ''),
        db('banners').distinct('image as f').whereNot('image', ''),
    ]);
    const names = (rows) => new Set(rows.map((r) => path.basename(decodeURI(String(r.f)))));
    return {
        [env.UPLOAD_DIR_USERS]: names(users),
        [env.UPLOAD_DIR_PAYMENT_PROOFS]: names(proofs),
        [env.UPLOAD_DIR_QR]: names(qr),
        [env.UPLOAD_DIR_BANNERS]: names(banners),
    };
}
/** Files older than a day that no row references. */
export async function orphanedUploads(action = env.UPLOAD_ORPHAN_ACTION) {
    const referenced = await referencedFiles();
    const cutoff = Date.now() - 24 * 3600 * 1000;
    const report = {};
    for (const [folder, names] of Object.entries(referenced)) {
        const directory = path.resolve(env.UPLOAD_ROOT, folder);
        let entries;
        try {
            entries = await readdir(directory);
        }
        catch {
            continue; // folder not created yet
        }
        const orphaned = [];
        for (const name of entries) {
            if (ignored(name) || names.has(name))
                continue;
            const info = await stat(path.join(directory, name)).catch(() => null);
            if (info?.isFile() && info.mtimeMs < cutoff)
                orphaned.push(name);
        }
        let moved = 0;
        if (action === 'quarantine' && orphaned.length) {
            const target = path.resolve(env.UPLOAD_ROOT, '_orphaned', today(), folder);
            await mkdir(target, { recursive: true });
            for (const name of orphaned) {
                await rename(path.join(directory, name), path.join(target, name));
                moved++;
            }
        }
        report[folder] = { files: entries.length, orphaned: orphaned.slice(0, 100), moved };
        if (orphaned.length > 100)
            report[folder].orphaned.push(`… and ${orphaned.length - 100} more`);
    }
    return { action, folders: report };
}
//# sourceMappingURL=cleanup.js.map