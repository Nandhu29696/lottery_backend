import { notFound } from '../../common/errors.js';
import { currentDateTime } from '../../common/time.js';
import { db } from '../../db/knex.js';
import { auditRepository } from '../../db/repositories/system.repository.js';
import { withTransaction } from '../../db/transaction.js';
import type { Principal } from '../auth/tokens.service.js';
import { shopSalesSummary } from './shop-reports.service.js';

export async function assignShopToAgent(shopId: number, agentId: number | null, actor: Principal) {
  return withTransaction(async (trx) => {
    const shop = await trx('api_shops').select('id').where('id', shopId).forUpdate().first();
    if (!shop) throw notFound('Shop not found');
    if (agentId !== null && !(await trx('agents').select('id').where('id', agentId).first())) {
      throw notFound('Agent not found');
    }

    const before = await trx('api_shop_agent_assignments').where('shop_id', shopId).forUpdate().first();
    if (agentId === null) {
      if (before) await trx('api_shop_agent_assignments').where('shop_id', shopId).delete();
    } else {
      const assignment = {
        shop_id: shopId,
        agent_id: agentId,
        assigned_by_type: actor.type,
        assigned_by_id: String(actor.id),
        assigned_at: currentDateTime(),
      };
      if (before) await trx('api_shop_agent_assignments').where('shop_id', shopId).update(assignment);
      else await trx('api_shop_agent_assignments').insert(assignment);
    }
    await auditRepository.record(
      {
        actorType: actor.type,
        actorId: actor.id,
        action: agentId === null ? 'shop.agent.unassign' : 'shop.agent.assign',
        entityType: 'api_shops',
        entityId: shopId,
        before: before ? { agentId: before.agent_id } : null,
        after: { agentId },
      },
      trx,
    );
    return { shopId, agentId };
  });
}

export async function listAssignedShops(agentId: number) {
  return db('api_shop_agent_assignments as x')
    .join('api_shops as s', 's.id', 'x.shop_id')
    .leftJoin('api_shop_regions as r', 'r.id', 's.region_id')
    .leftJoin('api_shop_areas as a', 'a.id', 's.area_id')
    .where('x.agent_id', agentId)
    .whereNull('s.archived_at') // owner 2026-12-08: archived shops leave the agent's list; reports keep them
    .select(
      's.id',
      's.shop_name as shopName',
      's.unique_name as uniqueName',
      's.status',
      'r.name as regionName',
      'a.name as areaName',
      's.last_login_at as lastLoginAt',
      'x.assigned_at as assignedAt',
    )
    .orderBy('s.shop_name');
}

export async function assignedShopReport(agentId: number, filter: { from: string; to: string; shopId?: number }) {
  const allowed = (await db('api_shop_agent_assignments')
    .join('api_shops as s', 's.id', 'api_shop_agent_assignments.shop_id')
    .leftJoin('api_shop_regions as r', 'r.id', 's.region_id')
    .leftJoin('api_shop_areas as a', 'a.id', 's.area_id')
    .select(
      'api_shop_agent_assignments.shop_id as shop_id',
      's.shop_name as shopName',
      's.unique_name as uniqueName',
      'r.name as regionName',
      'a.name as areaName',
    )
    .where('api_shop_agent_assignments.agent_id', agentId)
    .modify((q) => filter.shopId !== undefined && q.where('api_shop_agent_assignments.shop_id', filter.shopId))) as {
    shop_id: number;
    shopName: string;
    uniqueName: string;
    regionName: string | null;
    areaName: string | null;
  }[];
  if (filter.shopId !== undefined && !allowed.length) throw notFound('Shop not found');
  const report = await shopSalesSummary(
    {
      ...filter,
      game: 'all',
      ...(filter.shopId === undefined ? { shopIds: allowed.map((a) => Number(a.shop_id)) } : {}),
    },
    filter.shopId === undefined ? 'shop' : 'day',
  );
  if (filter.shopId === undefined) return report;
  const shop = allowed[0]!;
  return {
    ...report,
    rows: report.rows.map((row) => ({
      ...row,
      shopId: Number(shop.shop_id),
      shopName: shop.shopName,
      uniqueName: shop.uniqueName,
      regionName: shop.regionName,
      areaName: shop.areaName,
    })),
  };
}
