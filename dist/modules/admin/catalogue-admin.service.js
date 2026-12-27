import { notFound } from '../../common/errors.js';
import { currentDateTime } from '../../common/time.js';
import { db } from '../../db/knex.js';
import { CATEGORY } from '../../db/repositories/catalogue.repository.js';
import { audit, catalogueChange, duplicate, inUse, invalidField } from './admin-common.js';
import { adminDigitPrizes, adminKuberaWin, assertWithinTarget, ensurePaybackSetting, checkKuberaPrice, checkPriceTable, } from '../payback/payback.service.js';
/**
 * Catalogue management (PHP Lottery_games: ticketcategory / three_digit / create_3d /
 * create_kubera, Game_types, Agent::edit_3d / edit_kubera).
 *
 * Differences from PHP (see PHP_VS_NODE_CHANGES.md §7):
 *  - records still used by draws, prices or unsettled tickets cannot be deleted;
 *  - 3D/4D tiers must belong to the price table's sub-category and the right game type;
 *  - new tier rows get a `type_name` (PHP left it empty, which breaks the
 *    admin-vs-agent price matching used for agent commission).
 */
export const CATEGORY_CODES = { digits: CATEGORY.DIGITS, state: CATEGORY.STATE, kubera: CATEGORY.KUBERA };
const kindOf = (code) => Object.entries(CATEGORY_CODES).find(([, c]) => c === String(code))?.[0] ?? 'unknown';
// ---------------------------------------------------------------------------
// Categories (ticket_category)
// ---------------------------------------------------------------------------
const categoryView = (c) => ({ id: c.id, kind: kindOf(c.category), name: c.sub_category });
export async function listCategories(kind) {
    const query = db('ticket_category').orderBy('id');
    if (kind)
        query.where('category', CATEGORY_CODES[kind]);
    return (await query).map(categoryView);
}
async function findCategory(id, trx) {
    const row = await (trx ?? db)('ticket_category').where('id', id).first();
    if (!row)
        throw notFound('Category not found');
    return row;
}
/** The sub-category must exist and be of the expected kind (422 otherwise). */
export async function requireCategory(id, kind, field = 'subCategoryId', trx) {
    const row = await (trx ?? db)('ticket_category').where('id', id).first();
    if (!row || String(row.category) !== CATEGORY_CODES[kind])
        throw invalidField(field, `Unknown ${kind} sub-category`);
    return row;
}
export async function createCategory(input, actor) {
    return catalogueChange(async (trx) => {
        const code = CATEGORY_CODES[input.kind];
        // PHP check_category_exists (same category + name)
        const exists = await trx('ticket_category').where({ category: code, sub_category: input.name }).forUpdate().first();
        if (exists)
            throw duplicate('CATEGORY_EXISTS', 'This category already exists', 'name');
        const [id] = await trx('ticket_category').insert({ category: code, sub_category: input.name });
        const created = { id: Number(id), kind: input.kind, name: input.name };
        await audit(actor, 'admin.category.create', { type: 'ticket_category', id: created.id }, { after: created }, trx);
        return created;
    });
}
/** Only the name can change: moving a sub-category to another game would orphan its draws and prices. */
export async function renameCategory(id, name, actor) {
    return catalogueChange(async (trx) => {
        const before = await findCategory(id, trx);
        const clash = await trx('ticket_category')
            .where({ category: before.category, sub_category: name })
            .whereNot('id', id)
            .first();
        if (clash)
            throw duplicate('CATEGORY_EXISTS', 'This category already exists', 'name');
        await trx('ticket_category').where('id', id).update({ sub_category: name });
        await audit(actor, 'admin.category.update', { type: 'ticket_category', id }, { before, after: { name } }, trx);
        return { id, kind: kindOf(before.category), name };
    });
}
export async function deleteCategory(id, actor) {
    return catalogueChange(async (trx) => {
        const before = await findCategory(id, trx);
        const ref = String(id);
        const counts = await Promise.all([
            trx('lotterygames').where('sub_category', ref).count({ n: '*' }).first(),
            trx('kubera_lotterygames').where('sub_category', ref).count({ n: '*' }).first(),
            trx('lotterydigitgames').where('sub_category', ref).count({ n: '*' }).first(),
            trx('3d_lottery').where('category', ref).count({ n: '*' }).first(),
            trx('kubera_tickets').where('category', ref).count({ n: '*' }).first(),
            trx('3d_4d_types').where('category_id', id).count({ n: '*' }).first(),
            trx('statelottery').where('category', ref).count({ n: '*' }).first(),
        ]);
        const [draws, kuberaDraws, templates, priceTables, kuberaPrices, gameTypes, stateLimits] = counts.map((c) => Number(c?.n ?? 0));
        const usage = { draws, kuberaDraws, templates, priceTables, kuberaPrices, gameTypes, stateLimits };
        if (Object.values(usage).some((n) => (n ?? 0) > 0)) {
            throw inUse('CATEGORY_IN_USE', 'The category is still used; remove its draws, templates and prices first', usage);
        }
        await trx('ticket_category').where('id', id).delete();
        await audit(actor, 'admin.category.delete', { type: 'ticket_category', id }, { before }, trx);
        return { id, deleted: true };
    });
}
// ---------------------------------------------------------------------------
// 3D / 4D game types (3d_4d_types) — game_type 1 = 4D, 2 = 3D
// ---------------------------------------------------------------------------
export const GAME_TYPE_CODES = { '4D': 1, '3D': 2 };
const gameTypeKind = (code) => (Number(code) === 1 ? '4D' : '3D');
const gameTypeView = (t) => ({
    id: t.id,
    subCategoryId: t.category_id,
    gameType: gameTypeKind(t.game_type),
    name: t.type_name,
    createdAt: t.created_at,
});
export async function listGameTypes(subCategoryId) {
    const query = db('3d_4d_types').orderBy('id');
    if (subCategoryId)
        query.where('category_id', subCategoryId);
    return (await query).map(gameTypeView);
}
async function findGameType(id, trx) {
    const row = await trx('3d_4d_types').where('id', id).forUpdate().first();
    if (!row)
        throw notFound('Game type not found');
    return row;
}
async function gameTypeUsage(id, trx) {
    const [p3, p4] = await Promise.all([
        trx('3d_price_selections').where('type_id', id).count({ n: '*' }).first(),
        trx('4d_price_selections').where('type_id', id).count({ n: '*' }).first(),
    ]);
    return Number(p3?.n ?? 0) + Number(p4?.n ?? 0);
}
export async function createGameType(input, actor) {
    return catalogueChange(async (trx) => {
        await requireCategory(input.subCategoryId, 'digits', 'subCategoryId', trx);
        const code = GAME_TYPE_CODES[input.gameType];
        const clash = await trx('3d_4d_types')
            .where({ category_id: input.subCategoryId, game_type: code, type_name: input.name })
            .first();
        if (clash)
            throw duplicate('GAME_TYPE_EXISTS', 'This game type already exists for the sub-category', 'name');
        const row = {
            category_id: input.subCategoryId,
            game_type: code,
            type_name: input.name,
            created_at: currentDateTime(),
        };
        const [id] = await trx('3d_4d_types').insert(row);
        const created = gameTypeView({ id: Number(id), ...row });
        await audit(actor, 'admin.game_type.create', { type: '3d_4d_types', id: created.id }, { after: created }, trx);
        return created;
    });
}
export async function updateGameType(id, input, actor) {
    return catalogueChange(async (trx) => {
        const before = await findGameType(id, trx);
        const next = {
            category_id: input.subCategoryId ?? before.category_id,
            game_type: input.gameType ? GAME_TYPE_CODES[input.gameType] : before.game_type,
            type_name: input.name ?? before.type_name,
        };
        const moves = next.category_id !== before.category_id || Number(next.game_type) !== Number(before.game_type);
        if (moves) {
            // A tier already used by price rows cannot switch sub-category or 3D/4D: sold tickets point at it.
            if ((await gameTypeUsage(id, trx)) > 0) {
                throw inUse('GAME_TYPE_IN_USE', 'The game type has prices; only its name can be changed');
            }
            await requireCategory(next.category_id, 'digits', 'subCategoryId', trx);
        }
        const clash = await trx('3d_4d_types').where(next).whereNot('id', id).first();
        if (clash)
            throw duplicate('GAME_TYPE_EXISTS', 'This game type already exists for the sub-category', 'name');
        await trx('3d_4d_types').where('id', id).update(next);
        const after = gameTypeView({ ...before, ...next });
        await audit(actor, 'admin.game_type.update', { type: '3d_4d_types', id }, { before, after }, trx);
        return after;
    });
}
export async function deleteGameType(id, actor) {
    return catalogueChange(async (trx) => {
        const before = await findGameType(id, trx);
        const used = await gameTypeUsage(id, trx);
        if (used > 0)
            throw inUse('GAME_TYPE_IN_USE', 'The game type is used by price tables', { priceRows: used });
        await trx('3d_4d_types').where('id', id).delete();
        await audit(actor, 'admin.game_type.delete', { type: '3d_4d_types', id }, { before }, trx);
        return { id, deleted: true };
    });
}
const tier3dView = (r, typeNames) => ({
    id: r.id,
    typeId: r.type_id,
    typeName: typeNames.get(r.type_id) ?? null,
    label: r.type_name,
    ticketPrice: r.ticket_price,
    winAbc: r.win_amount_abc,
    winBc: r.win_amount_bc,
    winC: r.win_amount_c,
});
const tier4dView = (r, typeNames) => ({
    id: r.id,
    typeId: r.type_id,
    typeName: typeNames.get(r.type_id) ?? null,
    label: r.type_name,
    ticketPrice: r.ticket_price,
    winAbcd: r.win_amount_abcd,
    winBcd: r.win_amount_bcd,
    winCd: r.win_amount_cd,
    winD: r.win_amount_d,
});
/** One query per table kind for any number of price tables (no N+1). */
async function priceTableViews(tables, executor = db) {
    if (!tables.length)
        return [];
    const ids = tables.map((t) => t.id);
    const [rows3d, rows4d, categories, types] = await Promise.all([
        executor('3d_price_selections').whereIn('lottery_id', ids.map(String)).orderBy('id'),
        executor('4d_price_selections').whereIn('lottery_id', ids).orderBy('id'),
        executor('ticket_category').whereIn('id', [...new Set(tables.map((t) => Number(t.category)))]),
        executor('3d_4d_types').select('id', 'type_name'),
    ]);
    const categoryNames = new Map(categories.map((c) => [c.id, c.sub_category]));
    const typeNames = new Map(types.map((t) => [t.id, t.type_name]));
    return tables.map((t) => ({
        id: t.id,
        subCategoryId: Number(t.category),
        subCategoryName: categoryNames.get(Number(t.category)) ?? null,
        agentId: t.agent_id,
        price1d: t['1D_price'],
        win1d: t['1D_amount'],
        price2d: t['2D_price'],
        win2d: t['2D_amount'],
        tiers3d: rows3d.filter((r) => String(r.lottery_id) === String(t.id)).map((r) => tier3dView(r, typeNames)),
        tiers4d: rows4d.filter((r) => Number(r.lottery_id) === t.id).map((r) => tier4dView(r, typeNames)),
        createdAt: t.created_at,
    }));
}
/** PHP get_3digit($agent_id): the price tables of one owner (0 = admin defaults). */
export async function listPriceTables(agentId, subCategoryId) {
    const query = db('3d_lottery').where('agent_id', agentId).orderBy('id');
    if (subCategoryId)
        query.where('category', String(subCategoryId));
    return priceTableViews(await query);
}
async function lockPriceTable(id, trx, ownerAgentId) {
    const query = trx('3d_lottery').where('id', id).forUpdate();
    if (ownerAgentId !== undefined)
        query.where('agent_id', ownerAgentId);
    const row = await query.first();
    if (!row)
        throw notFound('Price table not found');
    return row;
}
export async function getPriceTable(id, ownerAgentId) {
    const query = db('3d_lottery').where('id', id);
    if (ownerAgentId !== undefined)
        query.where('agent_id', ownerAgentId);
    const row = await query.first();
    if (!row)
        throw notFound('Price table not found');
    return (await priceTableViews([row]))[0];
}
/** Tiers must be 3D/4D types of this sub-category, each at most once per table. */
async function checkTiers(subCategoryId, input, trx) {
    const types = await trx('3d_4d_types').where('category_id', subCategoryId);
    const byId = new Map(types.map((t) => [t.id, t]));
    const check = (tiers, gameType, field) => {
        const seen = new Set();
        tiers.forEach((tier, i) => {
            const type = byId.get(tier.typeId);
            if (!type || gameTypeKind(type.game_type) !== gameType) {
                throw invalidField(`${field}.${i}.typeId`, `Not a ${gameType} game type of this sub-category`);
            }
            if (seen.has(tier.typeId))
                throw invalidField(`${field}.${i}.typeId`, 'Each game type can appear only once');
            seen.add(tier.typeId);
        });
    };
    check(input.tiers3d, '3D', 'tiers3d');
    check(input.tiers4d, '4D', 'tiers4d');
    return byId;
}
/**
 * `type_name` of a tier row. The purchase code pairs an agent's tier with the admin
 * tier of the same name to compute the agent's price difference, so an agent row
 * takes the admin row's label; an existing label is kept; otherwise the game type name.
 */
async function tierLabels(table, subCategoryId, agentId, trx) {
    if (agentId === 0)
        return new Map();
    const admin = await trx('3d_lottery')
        .where({ category: String(subCategoryId), agent_id: 0 })
        .first();
    if (!admin)
        return new Map();
    const rows = table === 'three'
        ? await trx('3d_price_selections')
            .select('type_id', 'type_name')
            .where({ lottery_id: String(admin.id), agent_id: 0 })
        : await trx('4d_price_selections').select('type_id', 'type_name').where({ lottery_id: admin.id, agent_id: 0 });
    return new Map(rows.filter((r) => r.type_name.trim()).map((r) => [r.type_id, r.type_name]));
}
/** Number of tickets in draws without a result that use any of these tier rows. */
async function openTicketsUsing(column, ids, trx) {
    if (!ids.length)
        return 0;
    const row = (await trx('digits_prizeselection as d')
        .whereIn(`d.${column}`, ids)
        .whereNotExists(function noResult() {
        this.select(trx.raw('1')).from('draw_results as r').whereRaw('r.game_name = d.ticket_id');
    })
        .count({ n: '*' })
        .first());
    return Number(row?.n ?? 0);
}
async function writeTiers(lotteryId, subCategoryId, agentId, input, types, trx) {
    const [existing3d, existing4d, labels3d, labels4d] = await Promise.all([
        trx('3d_price_selections').where('lottery_id', String(lotteryId)),
        trx('4d_price_selections').where('lottery_id', lotteryId),
        tierLabels('three', subCategoryId, agentId, trx),
        tierLabels('four', subCategoryId, agentId, trx),
    ]);
    const label = (labels, current, typeId) => labels.get(typeId) ??
        (current && current.type_id === typeId && current.type_name.trim()
            ? current.type_name
            : (types.get(typeId)?.type_name ?? ''));
    // Rows sent with an id must belong to this table (PHP: WHERE id = ? AND lottery_id = ?).
    const known3d = new Map(existing3d.map((r) => [r.id, r]));
    const known4d = new Map(existing4d.map((r) => [r.id, r]));
    input.tiers3d.forEach((t, i) => {
        if (t.id !== undefined && !known3d.has(t.id))
            throw invalidField(`tiers3d.${i}.id`, 'Tier does not belong to this price table');
    });
    input.tiers4d.forEach((t, i) => {
        if (t.id !== undefined && !known4d.has(t.id))
            throw invalidField(`tiers4d.${i}.id`, 'Tier does not belong to this price table');
    });
    // PHP deletes every row that is not sent again. Node refuses when unsettled tickets use it.
    const removed3d = existing3d.filter((r) => !input.tiers3d.some((t) => t.id === r.id)).map((r) => r.id);
    const removed4d = existing4d.filter((r) => !input.tiers4d.some((t) => t.id === r.id)).map((r) => r.id);
    const [open3d, open4d] = await Promise.all([
        openTicketsUsing('3d_id', removed3d, trx),
        openTicketsUsing('4d_id', removed4d, trx),
    ]);
    if (open3d + open4d > 0) {
        throw inUse('TIER_IN_USE', 'A removed tier has tickets in draws without a result; keep it until the draw is settled', {
            tiers3d: removed3d,
            tiers4d: removed4d,
            openTickets: open3d + open4d,
        });
    }
    if (removed3d.length)
        await trx('3d_price_selections').whereIn('id', removed3d).delete();
    if (removed4d.length)
        await trx('4d_price_selections').whereIn('id', removed4d).delete();
    for (const t of input.tiers3d) {
        const row = {
            agent_id: agentId,
            type_id: t.typeId,
            type_name: label(labels3d, t.id ? known3d.get(t.id) : undefined, t.typeId),
            ticket_price: t.ticketPrice,
            win_amount_abc: t.winAbc,
            win_amount_bc: t.winBc,
            win_amount_c: t.winC,
        };
        if (t.id)
            await trx('3d_price_selections').where('id', t.id).update(row);
        else
            await trx('3d_price_selections').insert({ ...row, lottery_id: String(lotteryId) });
    }
    for (const t of input.tiers4d) {
        const row = {
            agent_id: agentId,
            type_id: t.typeId,
            type_name: label(labels4d, t.id ? known4d.get(t.id) : undefined, t.typeId),
            ticket_price: t.ticketPrice,
            win_amount_abcd: t.winAbcd,
            win_amount_bcd: t.winBcd,
            win_amount_cd: t.winCd,
            win_amount_d: t.winD,
        };
        if (t.id)
            await trx('4d_price_selections').where('id', t.id).update(row);
        else
            await trx('4d_price_selections').insert({ ...row, lottery_id: lotteryId });
    }
}
const mainColumns = (input) => ({
    '1D_price': input.price1d,
    '1D_amount': input.win1d,
    '2D_price': input.price2d,
    '2D_amount': input.win2d,
});
/**
 * Owner 2026-12-14 (new 4D tier not showing): a tier ADDED to the admin defaults is copied, with
 * the admin's prices and label, into every agent table of the same lottery that does not have
 * that tier yet, so agents and their customers see it at once (an agent's customers buy only
 * from the agent's table). Existing agent prices are never changed, and only tiers added in this
 * save are copied, so a tier removed from one agent's table on purpose is not brought back.
 * A new agent already starts with a copy of the admin tables (copyAdminPriceTables).
 */
async function shareNewAdminTiers(adminTableId, subCategoryId, added, trx) {
    if (!added.three.length && !added.four.length)
        return { tables: 0, tiers: 0 };
    const agentTables = await trx('3d_lottery')
        .where('category', String(subCategoryId))
        .where('agent_id', '>', 0)
        .select('id', 'agent_id');
    if (!agentTables.length)
        return { tables: 0, tiers: 0 };
    const [admin3d, admin4d] = await Promise.all([
        added.three.length
            ? trx('3d_price_selections')
                .where({ lottery_id: String(adminTableId), agent_id: 0 })
                .whereIn('type_id', added.three)
            : [],
        added.four.length
            ? trx('4d_price_selections')
                .where({ lottery_id: adminTableId, agent_id: 0 })
                .whereIn('type_id', added.four)
            : [],
    ]);
    const ids = agentTables.map((t) => t.id);
    const [have3d, have4d] = await Promise.all([
        trx('3d_price_selections').whereIn('lottery_id', ids.map(String)).select('lottery_id', 'type_id'),
        trx('4d_price_selections').whereIn('lottery_id', ids).select('lottery_id', 'type_id'),
    ]);
    const has = (rows) => new Set(rows.map((r) => `${Number(r.lottery_id)}|${Number(r.type_id)}`));
    const has3d = has(have3d);
    const has4d = has(have4d);
    const rows3d = [];
    const rows4d = [];
    for (const table of agentTables) {
        for (const { id: _id, ...r } of admin3d)
            if (!has3d.has(`${table.id}|${r.type_id}`))
                rows3d.push({ ...r, lottery_id: String(table.id), agent_id: table.agent_id });
        for (const { id: _id, ...r } of admin4d)
            if (!has4d.has(`${table.id}|${r.type_id}`))
                rows4d.push({ ...r, lottery_id: table.id, agent_id: table.agent_id });
    }
    if (rows3d.length)
        await trx('3d_price_selections').insert(rows3d);
    if (rows4d.length)
        await trx('4d_price_selections').insert(rows4d);
    return { tables: agentTables.length, tiers: rows3d.length + rows4d.length };
}
/** Tier types added by a save: sent without a row id. */
const addedTiers = (input) => ({
    three: input.tiers3d.filter((t) => !t.id).map((t) => t.typeId),
    four: input.tiers4d.filter((t) => !t.id).map((t) => t.typeId),
});
/** PHP add_3d: one table per (sub-category, owner). */
export async function createPriceTable(input, actor) {
    return catalogueChange(async (trx) => {
        await requireCategory(input.subCategoryId, 'digits', 'subCategoryId', trx);
        if (input.agentId > 0 && !(await trx('agents').where('id', input.agentId).first())) {
            throw invalidField('agentId', 'Unknown agent');
        }
        const types = await checkTiers(input.subCategoryId, input, trx);
        const clash = await trx('3d_lottery')
            .where({ category: String(input.subCategoryId), agent_id: input.agentId })
            .forUpdate()
            .first();
        if (clash)
            throw duplicate('PRICE_TABLE_EXISTS', 'This category already exists for the selected agent!', 'subCategoryId');
        const [id] = await trx('3d_lottery').insert({
            category: String(input.subCategoryId),
            agent_id: input.agentId,
            ...mainColumns(input),
            '3D_price': '',
            '3D_amount': '',
            created_at: currentDateTime(),
        });
        await writeTiers(Number(id), input.subCategoryId, input.agentId, input, types, trx);
        const shared = input.agentId === 0
            ? await shareNewAdminTiers(Number(id), input.subCategoryId, addedTiers(input), trx)
            : undefined;
        const [after] = await priceTableViews([(await trx('3d_lottery').where('id', id).first())], trx);
        await audit(actor, 'admin.price_table.create', { type: '3d_lottery', id: Number(id) }, { after, ...(shared?.tiers ? { sharedWithAgents: shared } : {}) }, trx);
        return after;
    });
}
/**
 * PHP update_3d: replaces the table's prices and tier list (rows not sent are removed).
 * `ownerAgentId` restricts the change to that agent's own table (agent self-service).
 * The sub-category and owner cannot change.
 */
export async function updatePriceTable(id, input, actor, ownerAgentId) {
    return catalogueChange(async (trx) => {
        const table = await lockPriceTable(id, trx, ownerAgentId);
        const [before] = await priceTableViews([table], trx);
        const subCategoryId = Number(table.category);
        const types = await checkTiers(subCategoryId, input, trx);
        if (actor.type === 'agent') {
            // plan P2 / decision D3: an agent's own prizes may not pay back more than the target
            const named = (tiers) => tiers.map((t) => ({ ...t, typeName: types.get(t.typeId)?.type_name ?? null }));
            // 1D / 2D of an agent's customers are paid the admin prizes: the agent's price is what is checked
            await ensurePaybackSetting();
            assertWithinTarget(checkPriceTable({ ...input, tiers3d: named(input.tiers3d), tiers4d: named(input.tiers4d) }, undefined, await adminDigitPrizes(subCategoryId, trx)));
        }
        await trx('3d_lottery').where('id', id).update(mainColumns(input));
        await writeTiers(id, subCategoryId, table.agent_id, input, types, trx);
        const shared = table.agent_id === 0 ? await shareNewAdminTiers(id, subCategoryId, addedTiers(input), trx) : undefined;
        const [after] = await priceTableViews([(await trx('3d_lottery').where('id', id).first())], trx);
        await audit(actor, actor.type === 'agent' ? 'agent.price_table.update' : 'admin.price_table.update', { type: '3d_lottery', id }, { before, after, ...(shared?.tiers ? { sharedWithAgents: shared } : {}) }, trx);
        return after;
    });
}
/** PHP delete3d: the table and its tiers. Refused while unsettled tickets use its tiers. */
export async function deletePriceTable(id, actor) {
    return catalogueChange(async (trx) => {
        const table = await lockPriceTable(id, trx);
        const [before] = await priceTableViews([table], trx);
        const open = (await openTicketsUsing('3d_id', before.tiers3d.map((t) => t.id), trx)) +
            (await openTicketsUsing('4d_id', before.tiers4d.map((t) => t.id), trx));
        if (open > 0) {
            throw inUse('TIER_IN_USE', 'Tickets in draws without a result use this price table', { openTickets: open });
        }
        await trx('3d_price_selections').where('lottery_id', String(id)).delete();
        await trx('4d_price_selections').where('lottery_id', id).delete();
        await trx('3d_lottery').where('id', id).delete();
        await audit(actor, 'admin.price_table.delete', { type: '3d_lottery', id }, { before }, trx);
        return { id, deleted: true };
    });
}
/**
 * PHP add_agent: a new agent starts with a copy of every admin price table
 * (Kubera prices are not copied — same as PHP). Node also copies the tier labels.
 */
export async function copyAdminPriceTables(agentId, trx) {
    const adminTables = await trx('3d_lottery').where('agent_id', 0).orderBy('id');
    for (const admin of adminTables) {
        const [newId] = await trx('3d_lottery').insert({
            category: admin.category,
            agent_id: agentId,
            '1D_price': admin['1D_price'],
            '2D_price': admin['2D_price'],
            '1D_amount': admin['1D_amount'],
            '2D_amount': admin['2D_amount'],
            '3D_price': '',
            '3D_amount': '',
            created_at: currentDateTime(),
        });
        const [rows3d, rows4d] = await Promise.all([
            trx('3d_price_selections')
                .where({ lottery_id: String(admin.id), agent_id: 0 })
                .orderBy('id'),
            trx('4d_price_selections').where({ lottery_id: admin.id, agent_id: 0 }).orderBy('id'),
        ]);
        if (rows3d.length) {
            await trx('3d_price_selections').insert(rows3d.map(({ id: _id, ...r }) => ({ ...r, lottery_id: String(newId), agent_id: agentId })));
        }
        if (rows4d.length) {
            await trx('4d_price_selections').insert(rows4d.map(({ id: _id, ...r }) => ({ ...r, lottery_id: Number(newId), agent_id: agentId })));
        }
    }
    return adminTables.length;
}
// ---------------------------------------------------------------------------
// Kubera prices (kubera_tickets)
// ---------------------------------------------------------------------------
const kuberaPriceView = (k) => ({
    id: k.id,
    subCategoryId: Number(k.category),
    agentId: k.agent_id,
    ticketName: k.ticket_name,
    price: k.price_amount,
    winAmount: k.win_amount,
    createdAt: k.created_at,
    updatedAt: k.updated_at,
});
export async function listKuberaPrices(agentId) {
    return (await db('kubera_tickets').where('agent_id', agentId).orderBy('id')).map(kuberaPriceView);
}
async function lockKuberaPrice(id, trx, ownerAgentId) {
    const query = trx('kubera_tickets').where('id', id).forUpdate();
    if (ownerAgentId !== undefined)
        query.where('agent_id', ownerAgentId);
    const row = await query.first();
    if (!row)
        throw notFound('Kubera price not found');
    return row;
}
export async function createKuberaPrice(input, actor) {
    return catalogueChange(async (trx) => {
        await requireCategory(input.subCategoryId, 'kubera', 'subCategoryId', trx);
        if (input.agentId > 0 && !(await trx('agents').where('id', input.agentId).first())) {
            throw invalidField('agentId', 'Unknown agent');
        }
        const clash = await trx('kubera_tickets')
            .where({ category: String(input.subCategoryId), agent_id: input.agentId })
            .forUpdate()
            .first();
        if (clash)
            throw duplicate('PRICE_TABLE_EXISTS', 'This category already exists for the selected agent!', 'subCategoryId');
        const [id] = await trx('kubera_tickets').insert({
            agent_id: input.agentId,
            ticket_name: input.ticketName,
            price_amount: input.price,
            win_amount: input.winAmount,
            category: String(input.subCategoryId),
        });
        const after = kuberaPriceView((await trx('kubera_tickets').where('id', id).first()));
        await audit(actor, 'admin.kubera_price.create', { type: 'kubera_tickets', id: Number(id) }, { after }, trx);
        return after;
    });
}
export async function updateKuberaPrice(id, input, actor, ownerAgentId) {
    return catalogueChange(async (trx) => {
        const before = await lockKuberaPrice(id, trx, ownerAgentId);
        const changes = {};
        if (input.ticketName !== undefined)
            changes.ticket_name = input.ticketName;
        if (input.price !== undefined)
            changes.price_amount = input.price;
        if (input.winAmount !== undefined)
            changes.win_amount = input.winAmount;
        if (actor.type === 'agent') {
            // plan P2 / decision D3: checked on the values after the change
            await ensurePaybackSetting();
            assertWithinTarget([
                checkKuberaPrice(changes.price_amount ?? before.price_amount, changes.win_amount ?? before.win_amount, undefined, await adminKuberaWin(Number(before.category), trx)),
            ]);
        }
        if (Object.keys(changes).length)
            await trx('kubera_tickets').where('id', id).update(changes);
        const after = kuberaPriceView((await trx('kubera_tickets').where('id', id).first()));
        await audit(actor, actor.type === 'agent' ? 'agent.kubera_price.update' : 'admin.kubera_price.update', { type: 'kubera_tickets', id }, { before: kuberaPriceView(before), after }, trx);
        return after;
    });
}
export async function deleteKuberaPrice(id, actor) {
    return catalogueChange(async (trx) => {
        const before = await lockKuberaPrice(id, trx);
        await trx('kubera_tickets').where('id', id).delete();
        await audit(actor, 'admin.kubera_price.delete', { type: 'kubera_tickets', id }, { before: kuberaPriceView(before) }, trx);
        return { id, deleted: true };
    });
}
//# sourceMappingURL=catalogue-admin.service.js.map