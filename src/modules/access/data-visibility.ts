import { cache } from '../../common/cache.js';
import { AppError } from '../../common/errors.js';
import { currentDateTime } from '../../common/time.js';
import { db } from '../../db/knex.js';
import { auditRepository } from '../../db/repositories/system.repository.js';
import { withTransaction } from '../../db/transaction.js';
import { logActivity } from '../../logging/activity.js';
import type { Principal } from '../auth/tokens.service.js';
import { can, type Access } from './access.service.js';
import { ALL_PERMISSIONS } from './permissions.js';

/**
 * Company-wide "hide data" switch (super admin "Sign-off" button in the panel header).
 * While it is on, every admin-panel user (the super admin too) and every agent
 * is refused data with HTTP 423 DATA_HIDDEN. Customer app, shop app and jobs are
 * not affected. Stored in api_settings (no migration); absent row = data shown.
 */

export const DATA_HIDDEN_KEY = 'panel.data_hidden';
const CACHE_KEY = 'setting:panel.data_hidden';
const CACHE_SECONDS = 5;

export interface DataVisibility {
  hidden: boolean;
  updatedAt: string | null;
  updatedBy: { type: string; id: string } | null;
}

async function load(): Promise<DataVisibility> {
  const row = await db('api_settings').where('key', DATA_HIDDEN_KEY).first();
  if (!row) return { hidden: false, updatedAt: null, updatedBy: null };
  return {
    hidden: row.value === '1',
    updatedAt: row.updated_at ? String(row.updated_at) : null,
    updatedBy: row.updated_by_type ? { type: String(row.updated_by_type), id: String(row.updated_by_id) } : null,
  };
}

export function getDataVisibility(): Promise<DataVisibility> {
  return cache.getOrLoad(CACHE_KEY, CACHE_SECONDS, load);
}

export const isSuperAdmin = (access: Access | null | undefined): boolean =>
  !!access && ALL_PERMISSIONS.every((p) => can(access, p));

export const dataHiddenError = () => new AppError(423, 'DATA_HIDDEN', 'Data is hidden by the super admin');

/** Throws 423 when data is hidden (the status / switch routes do not call it). */
export async function assertDataVisible(): Promise<void> {
  if ((await getDataVisibility()).hidden) throw dataHiddenError();
}

export async function setDataVisibility(actor: Principal, hidden: boolean): Promise<DataVisibility> {
  await withTransaction(async (trx) => {
    const before = await trx('api_settings').where('key', DATA_HIDDEN_KEY).forUpdate().first();
    const values = {
      value: hidden ? '1' : '0',
      updated_by_type: actor.type,
      updated_by_id: String(actor.id),
      updated_at: currentDateTime(),
    };
    if (before) await trx('api_settings').where('key', DATA_HIDDEN_KEY).update(values);
    else await trx('api_settings').insert({ key: DATA_HIDDEN_KEY, ...values });
    await auditRepository.record(
      {
        actorType: actor.type,
        actorId: actor.id,
        action: hidden ? 'panel.data_hidden' : 'panel.data_shown',
        entityType: 'api_settings',
        entityId: DATA_HIDDEN_KEY,
        before: { hidden: before ? before.value === '1' : false },
        after: { hidden },
      },
      trx,
    );
  });
  cache.invalidate(CACHE_KEY);
  logActivity({
    action: hidden ? 'panel.data_hidden' : 'panel.data_shown',
    entity: { type: 'api_settings', id: DATA_HIDDEN_KEY },
    details: { after: { hidden } },
  });
  return getDataVisibility();
}
