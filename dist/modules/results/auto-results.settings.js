import { currentDateTime } from '../../common/time.js';
import { db } from '../../db/knex.js';
import { auditRepository } from '../../db/repositories/system.repository.js';
import { withTransaction } from '../../db/transaction.js';
export const AUTO_KEY_PREFIX = 'results.auto.';
const KEY_PREFIX = AUTO_KEY_PREFIX;
const keyOf = (kind, subCategoryId) => `${KEY_PREFIX}${kind}.${subCategoryId}`;
const view = (row) => ({
    enabled: row?.value === '1',
    updatedBy: row?.updated_by_type ? { type: row.updated_by_type, id: Number(row.updated_by_id) } : null,
    updatedAt: row?.updated_at ? String(row.updated_at).slice(0, 19) : null,
});
/** Automatic-result setting of every lottery, by "kind:subCategoryId". */
export async function autoDeclareSettings() {
    const rows = (await db('api_settings').where('key', 'like', `${KEY_PREFIX}%`));
    return new Map(rows.map((r) => {
        const [kind, id] = r.key.slice(KEY_PREFIX.length).split('.');
        return [`${kind}:${id}`, view(r)];
    }));
}
/** Switches automatic results on or off for one lottery. Audited. */
export async function setAutoDeclare(kind, subCategoryId, enabled, actor) {
    const key = keyOf(kind, subCategoryId);
    return withTransaction(async (trx) => {
        const before = (await trx('api_settings').where('key', key).forUpdate().first());
        if (view(before).enabled === enabled)
            return view(before);
        const values = {
            value: enabled ? '1' : '0',
            updated_by_type: actor.type,
            updated_by_id: String(actor.id),
            updated_at: currentDateTime(),
        };
        if (before)
            await trx('api_settings').where('key', key).update(values);
        else
            await trx('api_settings').insert({ key, ...values });
        await auditRepository.record({
            actorType: actor.type,
            actorId: actor.id,
            action: enabled ? 'result.auto_declare.on' : 'result.auto_declare.off',
            entityType: 'ticket_category',
            entityId: subCategoryId,
            before: { autoDeclare: view(before).enabled },
            after: { autoDeclare: enabled, kind },
        }, trx);
        return view((await trx('api_settings').where('key', key).first()));
    });
}
//# sourceMappingURL=auto-results.settings.js.map