import type { Knex } from 'knex';
import { AppError, notFound } from '../../common/errors.js';
import { env } from '../../config/env.js';
import { currentDateTime } from '../../common/time.js';
import { db } from '../../db/knex.js';
import { auditRepository } from '../../db/repositories/system.repository.js';
import { withTransaction } from '../../db/transaction.js';
import { logActivity } from '../../logging/activity.js';
import { recordApproval } from '../accounts/account-approval.service.js';
import type { Principal } from '../auth/tokens.service.js';

/**
 * Plan P4 / S1 (CUSTOMER_AGENT_SHOP_PLAN.md §3): shop accounts, regions and areas.
 *
 * Rules carried over from PHP (admin/application/controllers/Auth.php register_shop,
 * shop_login, check_shop_status): a shop registers from the app with its name, mobile,
 * region, area, a 3-character unique name (letters and digits) and the device id; it
 * cannot sell until the admin activates it; it signs in with mobile + device id (D4).
 *
 * Fixed: the server decides the account type and status on every sale, not only at
 * sign-in (a deactivated shop that stays signed in can no longer sell).
 */

export interface ShopRow {
  id: number;
  legacy_id: number | null;
  shop_name: string;
  mobile: string;
  unique_name: string;
  device_id: string;
  region_id: number;
  area_id: number;
  status: number;
  status_reason: string | null;
  created_at: string;
  updated_at: string | null;
  last_login_at: string | null;
  archived_at?: string | null;
}

export const SHOP_STATUS = { INACTIVE: 0, ACTIVE: 1 } as const;

type Exec = Knex | Knex.Transaction;
const actorOf = (p: Principal) => ({ actorType: p.type, actorId: p.id });

// ---------------------------------------------------------------------------
// Regions and areas
// ---------------------------------------------------------------------------

const regionQuery = () =>
  db('api_shop_regions as r').select(
    'r.id',
    'r.name',
    'r.status',
    'r.created_at as createdAt',
    db.raw('(SELECT COUNT(*) FROM api_shop_areas a WHERE a.region_id = r.id) AS areas'),
    db.raw('(SELECT COUNT(*) FROM api_shops s WHERE s.region_id = r.id) AS shops'),
  );

const regionView = (r: Record<string, unknown>) => ({
  id: Number(r.id),
  name: String(r.name),
  createdAt: r.createdAt as string,
  areas: Number(r.areas),
  shops: Number(r.shops),
  status: Number(r.status),
});

export function listRegions(onlyActive = false) {
  const q = regionQuery().orderBy('r.name');
  if (onlyActive) q.where('r.status', 1);
  return q.then((rows: Record<string, unknown>[]) => rows.map(regionView));
}

export async function findRegion(id: number) {
  const region = (await regionQuery().where('r.id', id).first()) as Record<string, unknown> | undefined;
  if (!region) throw notFound('Region not found');
  return regionView(region);
}

const areasQuery = () =>
  db('api_shop_areas as a')
    .join('api_shop_regions as r', 'r.id', 'a.region_id')
    .select(
      'a.id',
      'a.name',
      'a.region_id as regionId',
      'r.name as regionName',
      'a.status',
      db.raw('(SELECT COUNT(*) FROM api_shops s WHERE s.area_id = a.id) AS shops'),
    );

const areaView = (r: Record<string, unknown>) => ({
  id: Number(r.id),
  name: String(r.name),
  regionId: Number(r.regionId),
  regionName: String(r.regionName),
  shops: Number(r.shops),
  status: Number(r.status),
});

export function listAreas(regionId?: number, onlyActive = false) {
  const q = areasQuery().orderBy('a.name');
  if (regionId !== undefined) q.where('a.region_id', regionId);
  if (onlyActive) q.where('a.status', 1).where('r.status', 1);
  return q.then((rows: Record<string, unknown>[]) => rows.map(areaView));
}

export async function findArea(id: number) {
  const area = (await areasQuery().where('a.id', id).first()) as Record<string, unknown> | undefined;
  if (!area) throw notFound('Area not found');
  return areaView(area);
}

const duplicateName = (what: string) =>
  new AppError(409, 'DUPLICATE_NAME', `A ${what} with this name already exists`, [
    { path: 'name', message: `A ${what} with this name already exists` },
  ]);

const isDuplicate = (error: unknown) => (error as { code?: string }).code === 'ER_DUP_ENTRY';

export async function saveRegion(actor: Principal, input: { name: string; status?: number }, id?: number) {
  return withTransaction(async (trx) => {
    const before = id ? await trx('api_shop_regions').where('id', id).forUpdate().first() : undefined;
    if (id && !before) throw notFound('Region not found');
    try {
      if (id) {
        await trx('api_shop_regions')
          .where('id', id)
          .update({ name: input.name, status: input.status ?? before.status, updated_at: currentDateTime() });
      } else {
        [id] = await trx('api_shop_regions').insert({ name: input.name, status: input.status ?? 1 });
      }
    } catch (error) {
      if (isDuplicate(error)) throw duplicateName('region');
      throw error;
    }
    await auditRepository.record(
      {
        ...actorOf(actor),
        action: before ? 'shop.region.update' : 'shop.region.create',
        entityType: 'api_shop_regions',
        entityId: id,
        before,
        after: input,
      },
      trx,
    );
    return { id: Number(id) };
  });
}

export async function saveArea(
  actor: Principal,
  input: { name: string; regionId: number; status?: number },
  id?: number,
) {
  return withTransaction(async (trx) => {
    const region = await trx('api_shop_regions').where('id', input.regionId).first();
    if (!region)
      throw new AppError(422, 'VALIDATION_FAILED', 'Request validation failed', [
        { path: 'regionId', message: 'Region not found' },
      ]);
    const before = id ? await trx('api_shop_areas').where('id', id).forUpdate().first() : undefined;
    if (id && !before) throw notFound('Area not found');
    if (before && before.region_id !== input.regionId) {
      const shops = await trx('api_shops').where('area_id', id).count({ n: '*' }).first();
      if (Number(shops?.n) > 0) {
        throw new AppError(409, 'AREA_IN_USE', 'Shops are registered in this area; it cannot move to another region');
      }
    }
    try {
      const row = { name: input.name, region_id: input.regionId, status: input.status ?? before?.status ?? 1 };
      if (id)
        await trx('api_shop_areas')
          .where('id', id)
          .update({ ...row, updated_at: currentDateTime() });
      else [id] = await trx('api_shop_areas').insert(row);
    } catch (error) {
      if (isDuplicate(error)) throw duplicateName('area in this region');
      throw error;
    }
    await auditRepository.record(
      {
        ...actorOf(actor),
        action: before ? 'shop.area.update' : 'shop.area.create',
        entityType: 'api_shop_areas',
        entityId: id,
        before,
        after: input,
      },
      trx,
    );
    return { id: Number(id) };
  });
}

export async function deleteRegionOrArea(actor: Principal, kind: 'region' | 'area', id: number) {
  return withTransaction(async (trx) => {
    const table = kind === 'region' ? 'api_shop_regions' : 'api_shop_areas';
    const row = await trx(table).where('id', id).forUpdate().first();
    if (!row) throw notFound(kind === 'region' ? 'Region not found' : 'Area not found');
    const shops = await trx('api_shops')
      .where(kind === 'region' ? 'region_id' : 'area_id', id)
      .count({ n: '*' })
      .first();
    const areas =
      kind === 'region' ? await trx('api_shop_areas').where('region_id', id).count({ n: '*' }).first() : undefined;
    if (Number(shops?.n) > 0 || Number(areas?.n ?? 0) > 0) {
      throw new AppError(
        409,
        'IN_USE',
        kind === 'region'
          ? 'This region still has areas or shops; deactivate it instead'
          : 'Shops are registered in this area; deactivate it instead',
      );
    }
    await trx(table).where('id', id).delete();
    await auditRepository.record(
      { ...actorOf(actor), action: `shop.${kind}.delete`, entityType: table, entityId: id, before: row },
      trx,
    );
  });
}

// ---------------------------------------------------------------------------
// Shops
// ---------------------------------------------------------------------------

export function findShop(id: number, exec: Exec = db): Promise<ShopRow | undefined> {
  return exec<ShopRow>('api_shops').where('id', id).first();
}

/** The shop with its region and area names (PHP shop_login join). */
export async function shopProfile(id: number) {
  const row = await db('api_shops as s')
    .leftJoin('api_shop_regions as r', 'r.id', 's.region_id')
    .leftJoin('api_shop_areas as a', 'a.id', 's.area_id')
    .where('s.id', id)
    .select('s.*', 'r.name as region_name', 'a.name as area_name')
    .first();
  return row as (ShopRow & { region_name: string | null; area_name: string | null }) | undefined;
}

const notActive = () => new AppError(403, 'SHOP_INACTIVE', 'Shop Not Activated Yet');

/** Every sale and report of the shop app goes through this: the shop must exist and be active. */
export async function requireActiveShop(id: number, exec: Exec = db, lock = false): Promise<ShopRow> {
  const q = exec<ShopRow>('api_shops').where('id', id);
  const shop = await (lock ? q.forShare().first() : q.first());
  if (!shop) throw new AppError(404, 'SHOP_NOT_FOUND', 'User does not exist');
  if (shop.status !== SHOP_STATUS.ACTIVE) throw notActive();
  return shop;
}

export interface ShopRegistration {
  name: string;
  mobile: string;
  deviceId: string;
  regionId: number;
  areaId: number;
  uniqueName: string;
}

const field = (path: string, message: string) => new AppError(422, 'VALIDATION_FAILED', message, [{ path, message }]);

/** PHP register_shop: same checks and messages; the new shop waits for activation. */
export async function registerShop(input: ShopRegistration, actor?: Principal) {
  const uniqueName = input.uniqueName.trim().toUpperCase();
  if (!/^\d{10}$/.test(input.mobile)) throw field('mobile', 'Invalid mobile number. It must be 10 digits');
  if (!/^[A-Z0-9]{3}$/.test(uniqueName)) {
    throw field('uniqueName', 'Unique name must be exactly 3 characters (letters and numbers only)');
  }
  return withTransaction(async (trx) => {
    const area = await trx('api_shop_areas as a')
      .join('api_shop_regions as r', 'r.id', 'a.region_id')
      .where({ 'a.id': input.areaId, 'a.region_id': input.regionId })
      .select('a.name as area_name', 'r.name as region_name', 'a.status as area_status', 'r.status as region_status')
      .first();
    if (!area || !area.area_status || !area.region_status) throw field('areaId', 'Select a valid region and area');
    if (await trx('api_shops').where('mobile', input.mobile).first()) {
      throw new AppError(409, 'MOBILE_EXISTS', 'Mobile Number Already Exists', [
        { path: 'mobile', message: 'Mobile Number Already Exists' },
      ]);
    }
    if (await trx('api_shops').where('unique_name', uniqueName).first()) {
      throw new AppError(409, 'UNIQUE_NAME_EXISTS', 'Unique Name already exists. Please choose another', [
        { path: 'uniqueName', message: 'Unique Name already exists. Please choose another' },
      ]);
    }
    let inserted: number[];
    try {
      inserted = await trx('api_shops').insert({
        shop_name: input.name.trim(),
        mobile: input.mobile,
        unique_name: uniqueName,
        device_id: input.deviceId,
        region_id: input.regionId,
        area_id: input.areaId,
        status: SHOP_STATUS.INACTIVE,
      });
    } catch (error) {
      if (isDuplicate(error)) throw new AppError(409, 'SHOP_EXISTS', 'Mobile Number or Unique Name already exists');
      throw error;
    }
    const id = Number(inserted[0]);
    // approvals plan §2: the shop waits for activation, which is recorded with the approver
    await recordApproval(trx, 'shop', id, 'pending', null);
    await auditRepository.record(
      {
        actorType: actor?.type ?? 'shop',
        actorId: actor?.id ?? id,
        action: 'shop.register',
        entityType: 'api_shops',
        entityId: id,
        after: { name: input.name, mobile: input.mobile, uniqueName, regionId: input.regionId, areaId: input.areaId },
      },
      trx,
    );
    return {
      id: Number(id),
      shopName: input.name.trim(),
      mobile: input.mobile,
      uniqueName,
      regionId: input.regionId,
      regionName: area.region_name as string,
      areaId: input.areaId,
      areaName: area.area_name as string,
    };
  });
}

/** owner 2026-12-08: a device id of '' means "the next sign-in sets the device". */
const DEVICE_OPEN = '';

/**
 * The shop's device is not fixed yet (owner 2026-12-08, option 1): a shop brought over
 * from the old app that has never signed in to the new one (its stored device id is
 * the old app's), or a shop whose device the admin reset.
 */
export function deviceIsOpen(shop: Pick<ShopRow, 'device_id' | 'legacy_id' | 'last_login_at'>) {
  return shop.device_id === DEVICE_OPEN || (shop.legacy_id !== null && shop.last_login_at === null);
}

const usableDeviceId = (deviceId: string) =>
  deviceId === deviceId.trim() && deviceId.length >= 4 && deviceId.length <= 64;

/**
 * PHP shop_login: mobile + device id. Messages are PHP's. The device id is compared
 * exactly; a shop that changes phone needs the admin to reset its device.
 * Owner 2026-12-08: when the device is not fixed yet (see deviceIsOpen), the first
 * sign-in of the active shop is accepted and its device id is saved; from then on
 * the normal check applies.
 */
export async function shopLogin(mobile: string, deviceId: string) {
  const shop = await db<ShopRow>('api_shops').where('mobile', mobile).first();
  if (!shop) throw new AppError(401, 'SHOP_NOT_FOUND', 'User does not exist');
  if (shop.device_id !== deviceId) {
    // owner 2026-12-09: while SHOP_DEVICE_CHECK is "update", any phone of an active shop is accepted and saved
    const updating = env.SHOP_DEVICE_CHECK === 'update';
    if (updating && shop.status !== SHOP_STATUS.ACTIVE) throw notActive();
    const bound =
      (updating || deviceIsOpen(shop)) &&
      shop.status === SHOP_STATUS.ACTIVE &&
      !shop.archived_at &&
      usableDeviceId(deviceId)
        ? await bindDevice(shop.id, deviceId, updating)
        : false;
    if (!bound) {
      logActivity({ action: 'auth.login.shop', status: 'failure', details: { shopId: shop.id, reason: 'device' } });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Login Failed. Invalid Mobile Number/Unique ID');
    }
  }
  if (shop.status !== SHOP_STATUS.ACTIVE) throw notActive();
  await db('api_shops').where('id', shop.id).update({ last_login_at: currentDateTime() });
  logActivity({ action: 'auth.login.shop', actor: { type: 'shop', id: shop.id } });
  return (await shopProfile(shop.id))!;
}

/** Saves the device of the first sign-in, if the device is still open (checked again under a lock). */
async function bindDevice(id: number, deviceId: string, anyDevice = false) {
  return withTransaction(async (trx) => {
    const shop = await trx<ShopRow>('api_shops').where('id', id).forUpdate().first();
    if (!shop || (!anyDevice && !deviceIsOpen(shop)) || shop.status !== SHOP_STATUS.ACTIVE || shop.archived_at) {
      return false;
    }
    await trx('api_shops').where('id', id).update({ device_id: deviceId, updated_at: currentDateTime() });
    await auditRepository.record(
      {
        actorType: 'shop',
        actorId: id,
        action: 'shop.device.bind',
        entityType: 'api_shops',
        entityId: id,
        before: {
          device:
            shop.device_id === DEVICE_OPEN ? 'reset by admin' : deviceIsOpen(shop) ? 'old app device' : 'another phone',
        },
        after: { device: anyDevice ? 'set by sign-in (device check: update)' : 'set by first sign-in' },
      },
      trx,
    );
    logActivity({ action: 'shop.device.bind', actor: { type: 'shop', id } });
    return true;
  });
}

/**
 * Admin "Reset device" (owner 2026-12-08): the shop is signed out and its next
 * sign-in sets the device, e.g. after it changes phone.
 */
export async function openShopDevice(actor: Principal, id: number) {
  return withTransaction(async (trx) => {
    const shop = await trx<ShopRow>('api_shops').where('id', id).forUpdate().first();
    if (!shop) throw notFound('Shop not found');
    await trx('api_shops').where('id', id).update({ device_id: DEVICE_OPEN, updated_at: currentDateTime() });
    await trx('api_refresh_tokens')
      .where({ subject_type: 'shop', subject_id: String(id) })
      .delete();
    await auditRepository.record(
      {
        ...actorOf(actor),
        action: 'shop.device.open',
        entityType: 'api_shops',
        entityId: id,
        after: { device: 'next sign-in sets it' },
      },
      trx,
    );
    logActivity({ action: 'shop.device.open', entity: { type: 'api_shops', id } });
    return { id, deviceOpen: true };
  });
}

export interface ShopFilter {
  q?: string;
  regionId?: number;
  areaId?: number;
  status?: number;
  /** owner 2026-12-08: archived shops are hidden unless asked for */
  archived?: 'hide' | 'only' | 'all';
}

export async function listShops(filter: ShopFilter, offset: number, limit: number) {
  const base = db('api_shops as s')
    .leftJoin('api_shop_regions as r', 'r.id', 's.region_id')
    .leftJoin('api_shop_areas as a', 'a.id', 's.area_id')
    .leftJoin('api_shop_agent_assignments as owner', 'owner.shop_id', 's.id')
    .leftJoin('agents as agent', 'agent.id', 'owner.agent_id');
  if (filter.regionId !== undefined) base.where('s.region_id', filter.regionId);
  if (filter.areaId !== undefined) base.where('s.area_id', filter.areaId);
  if (filter.status !== undefined) base.where('s.status', filter.status);
  if ((filter.archived ?? 'hide') === 'hide') base.whereNull('s.archived_at');
  else if (filter.archived === 'only') base.whereNotNull('s.archived_at');
  if (filter.q) {
    const like = `%${filter.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    base.where((w) =>
      w.where('s.shop_name', 'like', like).orWhere('s.mobile', 'like', like).orWhere('s.unique_name', 'like', like),
    );
  }
  const total = Number(((await base.clone().count({ n: '*' }).first()) as { n: number | string } | undefined)?.n ?? 0);
  const rows = await base
    .clone()
    .select(
      's.id',
      's.shop_name as shopName',
      's.mobile',
      's.unique_name as uniqueName',
      's.region_id as regionId',
      'r.name as regionName',
      's.area_id as areaId',
      'a.name as areaName',
      'owner.agent_id as agentId',
      'agent.name as agentName',
      's.status',
      's.status_reason as statusReason',
      's.created_at as createdAt',
      's.last_login_at as lastLoginAt',
      's.legacy_id as legacyId',
      's.archived_at as archivedAt',
      db.raw("(s.device_id = '' OR (s.legacy_id IS NOT NULL AND s.last_login_at IS NULL)) AS deviceOpen"),
    )
    .orderBy('s.id', 'desc')
    .offset(offset)
    .limit(limit);
  return {
    rows: rows.map((r: Record<string, unknown>) => ({
      ...r,
      status: Number(r.status),
      deviceOpen: Boolean(Number(r.deviceOpen)),
    })),
    total,
  };
}

/**
 * Deletes a shop that never sold (owner 2026-12-08), e.g. a wrong or test registration.
 * A shop with any bill, ticket line or earlier sales history is refused: its money
 * records and reports must stay, so it can only be deactivated. With the shop go its
 * own settings (bill numbering, agent assignment, shop prices, sign-in sessions, the
 * approval entry, result-message addresses); messages already sent, support requests
 * and the audit log are kept as history. The mobile and unique name become free again.
 */
const many = (n: number, one: string, more: string) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : more}`;

/** owner 2026-12-08 (option A): say what blocks the delete, and what to do instead. */
function salesBlockMessage(name: string, [bills = 0, digitLines = 0, kuberaLines = 0, historyLines = 0]: number[]) {
  const parts: string[] = [];
  if (bills > 0) parts.push(many(bills, 'bill', 'bills'));
  if (digitLines + kuberaLines > 0) parts.push(many(digitLines + kuberaLines, 'ticket', 'tickets'));
  if (historyLines > 0) parts.push(`${many(historyLines, 'ticket', 'tickets')} from the old shop system`);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
  return `${name} cannot be deleted because it has sales: ${list}. These must stay in the reports. Archive the shop to hide it from the lists, or deactivate it to stop sales.`;
}

export async function deleteShop(actor: Principal, id: number) {
  return withTransaction(async (trx) => {
    const shop = await trx<ShopRow>('api_shops').where('id', id).forUpdate().first();
    if (!shop) throw notFound('Shop not found');
    const counts = await Promise.all(
      ['api_shop_bills', 'api_shop_digit_lines', 'api_shop_kubera_lines', 'api_shop_history_lines'].map(async (table) =>
        Number((await trx(table).where('shop_id', id).count({ n: '*' }).first())?.n ?? 0),
      ),
    );
    if (counts.some((n) => n > 0)) {
      throw new AppError(409, 'SHOP_HAS_SALES', salesBlockMessage(shop.shop_name, counts), {
        bills: counts[0],
        digitLines: counts[1],
        kuberaLines: counts[2],
        historyLines: counts[3],
      });
    }
    await trx('api_shop_bill_sequences').where('shop_id', id).delete();
    await trx('api_shop_agent_assignments').where('shop_id', id).delete();
    await trx('api_shop_price_overrides').where({ scope_type: 'shop', scope_id: id }).delete();
    await trx('api_refresh_tokens')
      .where({ subject_type: 'shop', subject_id: String(id) })
      .delete();
    await trx('api_account_approvals').where({ subject_type: 'shop', subject_id: id }).delete();
    await trx('api_notification_recipients').where({ kind: 'shop', ref_id: id }).delete();
    await trx('api_shops').where('id', id).delete();
    await auditRepository.record(
      { ...actorOf(actor), action: 'shop.delete', entityType: 'api_shops', entityId: id, before: shop },
      trx,
    );
    logActivity({ action: 'shop.delete', entity: { type: 'api_shops', id }, details: { mobile: shop.mobile } });
    return { id, deleted: true };
  });
}

export async function updateShop(
  actor: Principal,
  id: number,
  input: Partial<{
    shopName: string;
    regionId: number;
    areaId: number;
    status: number;
    statusReason: string | null;
    resetDevice: string;
  }>,
) {
  return withTransaction(async (trx) => {
    const before = await trx<ShopRow>('api_shops').where('id', id).forUpdate().first();
    if (!before) throw notFound('Shop not found');
    if (before.archived_at && input.status === SHOP_STATUS.ACTIVE) {
      throw new AppError(409, 'SHOP_ARCHIVED', 'This shop is archived. Restore it before activating it.');
    }
    const regionId = input.regionId ?? before.region_id;
    const areaId = input.areaId ?? before.area_id;
    if (input.regionId !== undefined || input.areaId !== undefined) {
      const area = await trx('api_shop_areas').where({ id: areaId, region_id: regionId }).first();
      if (!area) throw field('areaId', 'The area is not in that region');
    }
    const change: Record<string, unknown> = { updated_at: currentDateTime() };
    if (input.shopName !== undefined) change.shop_name = input.shopName.trim();
    if (input.regionId !== undefined) change.region_id = regionId;
    if (input.areaId !== undefined) change.area_id = areaId;
    if (input.status !== undefined) change.status = input.status;
    if (input.statusReason !== undefined) change.status_reason = input.statusReason;
    if (input.resetDevice !== undefined) change.device_id = input.resetDevice;
    await trx('api_shops').where('id', id).update(change);
    const action =
      input.status !== undefined && input.status !== before.status
        ? input.status === SHOP_STATUS.ACTIVE
          ? 'shop.activate'
          : 'shop.deactivate'
        : input.resetDevice !== undefined
          ? 'shop.device.reset'
          : 'shop.update';
    if (action === 'shop.activate' || action === 'shop.deactivate') {
      await recordApproval(
        trx,
        'shop',
        id,
        action === 'shop.activate' ? 'approved' : 'rejected',
        { type: actor.type, id: actor.id },
        input.statusReason ?? null,
      );
    }
    await auditRepository.record(
      {
        ...actorOf(actor),
        action,
        entityType: 'api_shops',
        entityId: id,
        before: {
          shopName: before.shop_name,
          regionId: before.region_id,
          areaId: before.area_id,
          status: before.status,
        },
        after: input.resetDevice !== undefined ? { ...input, resetDevice: '(new device id)' } : input,
      },
      trx,
    );
    return { id, action };
  });
}

/**
 * Archive a shop (owner 2026-12-08, option C): it leaves the shop list, the shop
 * dropdowns and the agent's shop list, and it is deactivated so it cannot sign in or
 * sell. Its bills, tickets and old-system history stay in every report. Restore
 * brings it back to the lists as a not-active shop; activating it is a separate step.
 */
export async function setShopArchived(actor: Principal, id: number, archive: boolean, reason?: string | null) {
  return withTransaction(async (trx) => {
    const before = await trx<ShopRow>('api_shops').where('id', id).forUpdate().first();
    if (!before) throw notFound('Shop not found');
    const archived = Boolean(before.archived_at);
    if (archived === archive) {
      throw new AppError(
        409,
        archive ? 'SHOP_ALREADY_ARCHIVED' : 'SHOP_NOT_ARCHIVED',
        archive ? 'This shop is already archived' : 'This shop is not archived',
      );
    }
    const now = currentDateTime();
    const change: Record<string, unknown> = archive
      ? {
          archived_at: now,
          archived_by_type: actor.type,
          archived_by_id: String(actor.id),
          status: SHOP_STATUS.INACTIVE,
          ...(reason !== undefined ? { status_reason: reason } : {}),
          updated_at: now,
        }
      : { archived_at: null, archived_by_type: null, archived_by_id: null, updated_at: now };
    await trx('api_shops').where('id', id).update(change);
    if (archive) {
      await trx('api_refresh_tokens')
        .where({ subject_type: 'shop', subject_id: String(id) })
        .delete();
    }
    const action = archive ? 'shop.archive' : 'shop.restore';
    await auditRepository.record(
      {
        ...actorOf(actor),
        action,
        entityType: 'api_shops',
        entityId: id,
        before: { status: before.status, statusReason: before.status_reason, archivedAt: before.archived_at ?? null },
        after: archive
          ? { status: SHOP_STATUS.INACTIVE, archivedAt: now, reason: reason ?? null }
          : { archivedAt: null },
      },
      trx,
    );
    logActivity({ action, entity: { type: 'api_shops', id } });
    return {
      id,
      archived: archive,
      archivedAt: archive ? now : null,
      status: archive ? SHOP_STATUS.INACTIVE : before.status,
    };
  });
}
