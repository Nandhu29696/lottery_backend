import { currentDateTime } from '../../common/time.js';
import { db } from '../../db/knex.js';
import { auditRepository } from '../../db/repositories/system.repository.js';
import { withTransaction } from '../../db/transaction.js';
import type { Principal } from '../auth/tokens.service.js';

/** Automatic-result switch per lottery (api_settings "results.auto.<kind>.<id>" = "1"). See auto-results.service.ts. */

type DrawKind = 'digits' | 'kubera';

export const AUTO_KEY_PREFIX = 'results.auto.';
const KEY_PREFIX = AUTO_KEY_PREFIX;
const keyOf = (kind: DrawKind, subCategoryId: number) => `${KEY_PREFIX}${kind}.${subCategoryId}`;

export interface AutoSettingRow {
  key: string;
  value: string;
  updated_by_type: string | null;
  updated_by_id: string | null;
  updated_at: unknown;
}

export interface AutoDeclare {
  enabled: boolean;
  updatedBy: { type: string; id: number } | null;
  updatedAt: string | null;
}

const view = (row: AutoSettingRow | undefined): AutoDeclare => ({
  enabled: row?.value === '1',
  updatedBy: row?.updated_by_type ? { type: row.updated_by_type, id: Number(row.updated_by_id) } : null,
  updatedAt: row?.updated_at ? String(row.updated_at).slice(0, 19) : null,
});

/** Automatic-result setting of every lottery, by "kind:subCategoryId". */
export async function autoDeclareSettings(): Promise<Map<string, AutoDeclare>> {
  const rows = (await db('api_settings').where('key', 'like', `${KEY_PREFIX}%`)) as AutoSettingRow[];
  return new Map(
    rows.map((r) => {
      const [kind, id] = r.key.slice(KEY_PREFIX.length).split('.');
      return [`${kind}:${id}`, view(r)];
    }),
  );
}

/** Switches automatic results on or off for one lottery. Audited. */
export async function setAutoDeclare(kind: DrawKind, subCategoryId: number, enabled: boolean, actor: Principal) {
  const key = keyOf(kind, subCategoryId);
  return withTransaction(async (trx) => {
    const before = (await trx('api_settings').where('key', key).forUpdate().first()) as AutoSettingRow | undefined;
    if (view(before).enabled === enabled) return view(before);
    const values = {
      value: enabled ? '1' : '0',
      updated_by_type: actor.type,
      updated_by_id: String(actor.id),
      updated_at: currentDateTime(),
    };
    if (before) await trx('api_settings').where('key', key).update(values);
    else await trx('api_settings').insert({ key, ...values });
    await auditRepository.record(
      {
        actorType: actor.type,
        actorId: actor.id,
        action: enabled ? 'result.auto_declare.on' : 'result.auto_declare.off',
        entityType: 'ticket_category',
        entityId: subCategoryId,
        before: { autoDeclare: view(before).enabled },
        after: { autoDeclare: enabled, kind },
      },
      trx,
    );
    return view((await trx('api_settings').where('key', key).first()) as AutoSettingRow);
  });
}
