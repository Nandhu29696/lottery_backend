import { Router } from 'express';
import { z } from 'zod';
import { sendCreated, sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import { principalOf } from '../../middleware/auth.js';
import { amountInput, documentRoutes, idParam, optionalIdQuery, adminArea } from './admin-common.js';
import { createCategory, createGameType, createKuberaPrice, createPriceTable, deleteCategory, deleteGameType, deleteKuberaPrice, deletePriceTable, getPriceTable, listCategories, listGameTypes, listKuberaPrices, listPriceTables, renameCategory, updateGameType, updateKuberaPrice, updatePriceTable, } from './catalogue-admin.service.js';
import { LIMIT_GAMES, listNumberLimits, setNumberLimit } from '../limits/number-limits.service.js';
import { listNumberRules, removeNumberRules, RULE_POSITIONS, saveNumberRules } from '../limits/number-rules.service.js';
/** /api/v1/admin — categories, 3D/4D game types, digit price tables, Kubera prices (super admin). */
const name = z.string().trim().min(1).max(100);
const subCategoryId = z.coerce.number().int().positive();
// owner 2026-12-11: the most tickets one number may sell in one draw; null = no limit
const numberLimitBody = z
    .object({
    subCategoryId: z.number().int().positive(),
    game: z.enum(LIMIT_GAMES),
    // owner 2026-12-13: 3D / 4D limits are per tier (3d_4d_types.id); 1D / 2D take none
    typeId: z.number().int().positive().nullable().default(null),
    maxTickets: z.number().int().min(1).max(1_000_000).nullable(),
})
    .openapi('NumberLimitUpdate');
// owner 2027-01-01: blocked numbers; maxBuyers null = nobody can buy, n = only the first n people per draw
const numberRulesBody = z
    .object({
    subCategoryId: z.number().int().positive(),
    positions: z.array(z.enum(RULE_POSITIONS)).min(1).max(3),
    numbers: z
        .array(z.string().regex(/^\d{1,4}$/))
        .min(1)
        .max(500),
    maxBuyers: z.number().int().min(1).max(1_000_000).nullable(),
})
    .openapi('NumberRulesSave');
const numberRulesRemoveBody = z
    .object({ ids: z.array(z.number().int().positive()).min(1).max(2000) })
    .openapi('NumberRulesRemove');
const categoryBody = z.object({ kind: z.enum(['digits', 'state', 'kubera']), name }).openapi('CategoryCreate');
const categoryPatch = z.object({ name }).openapi('CategoryUpdate');
const categoryQuery = z.object({ kind: z.enum(['digits', 'state', 'kubera']).optional() });
const gameTypeBody = z
    .object({ subCategoryId: z.number().int().positive(), gameType: z.enum(['3D', '4D']), name })
    .openapi('GameTypeCreate');
const gameTypePatch = gameTypeBody.partial().openapi('GameTypeUpdate');
const gameTypeQuery = z.object({ subCategoryId: subCategoryId.optional() });
const zero = amountInput.default('0');
const tier3d = z.object({
    id: z.number().int().positive().optional(),
    typeId: z.number().int().positive(),
    ticketPrice: amountInput,
    winAbc: zero,
    winBc: zero,
    winC: zero,
});
const tier4d = z.object({
    id: z.number().int().positive().optional(),
    typeId: z.number().int().positive(),
    ticketPrice: amountInput,
    winAbcd: zero,
    winBcd: zero,
    winCd: zero,
    winD: zero,
});
export const priceTableBody = z
    .object({
    price1d: amountInput,
    win1d: amountInput,
    price2d: amountInput,
    win2d: amountInput,
    tiers3d: z.array(tier3d).max(20).default([]),
    tiers4d: z.array(tier4d).max(20).default([]),
})
    .openapi('PriceTableUpdate');
const priceTableCreate = priceTableBody
    .extend({ subCategoryId: z.number().int().positive(), agentId: z.number().int().min(0).default(0) })
    .openapi('PriceTableCreate');
const ownerQuery = z.object({ agentId: optionalIdQuery, subCategoryId: subCategoryId.optional() });
const ticketName = z.string().trim().min(1).max(5);
const kuberaPriceCreate = z
    .object({
    subCategoryId: z.number().int().positive(),
    agentId: z.number().int().min(0).default(0),
    ticketName: ticketName.default('A-J'),
    price: amountInput,
    winAmount: amountInput,
})
    .openapi('KuberaPriceCreate');
export const kuberaPricePatch = z
    .object({ ticketName: ticketName.optional(), price: amountInput.optional(), winAmount: amountInput.optional() })
    .openapi('KuberaPriceUpdate');
documentRoutes('Admin: catalogue', [
    { method: 'get', path: '/api/v1/admin/categories', summary: 'Game sub-categories', query: categoryQuery },
    {
        method: 'post',
        path: '/api/v1/admin/categories',
        summary: 'Create a sub-category',
        body: categoryBody,
        created: true,
    },
    {
        method: 'patch',
        path: '/api/v1/admin/categories/{id}',
        summary: 'Rename a sub-category',
        params: idParam,
        body: categoryPatch,
    },
    {
        method: 'delete',
        path: '/api/v1/admin/categories/{id}',
        summary: 'Delete an unused sub-category',
        params: idParam,
    },
    { method: 'get', path: '/api/v1/admin/game-types', summary: '3D/4D game types (tiers)', query: gameTypeQuery },
    {
        method: 'post',
        path: '/api/v1/admin/game-types',
        summary: 'Create a 3D/4D game type',
        body: gameTypeBody,
        created: true,
    },
    {
        method: 'patch',
        path: '/api/v1/admin/game-types/{id}',
        summary: 'Update a game type',
        params: idParam,
        body: gameTypePatch,
    },
    { method: 'delete', path: '/api/v1/admin/game-types/{id}', summary: 'Delete an unused game type', params: idParam },
    {
        method: 'get',
        path: '/api/v1/admin/price-tables',
        summary: 'Digit price tables of an owner (agentId 0 = admin defaults)',
        query: ownerQuery,
    },
    {
        method: 'get',
        path: '/api/v1/admin/price-tables/{id}',
        summary: 'One digit price table with its tiers',
        params: idParam,
    },
    {
        method: 'post',
        path: '/api/v1/admin/price-tables',
        summary: 'Create a digit price table (1D/2D prices and 3D/4D tiers)',
        body: priceTableCreate,
        created: true,
    },
    {
        method: 'put',
        path: '/api/v1/admin/price-tables/{id}',
        summary: 'Replace prices and tiers (tiers not sent are removed unless unsettled tickets use them)',
        params: idParam,
        body: priceTableBody,
    },
    { method: 'delete', path: '/api/v1/admin/price-tables/{id}', summary: 'Delete a digit price table', params: idParam },
    { method: 'get', path: '/api/v1/admin/kubera-prices', summary: 'Kubera prices of an owner', query: ownerQuery },
    {
        method: 'post',
        path: '/api/v1/admin/kubera-prices',
        summary: 'Create a Kubera price',
        body: kuberaPriceCreate,
        created: true,
    },
    {
        method: 'patch',
        path: '/api/v1/admin/kubera-prices/{id}',
        summary: 'Update a Kubera price',
        params: idParam,
        body: kuberaPricePatch,
    },
    { method: 'delete', path: '/api/v1/admin/kubera-prices/{id}', summary: 'Delete a Kubera price', params: idParam },
    {
        method: 'get',
        path: '/api/v1/admin/number-limits',
        summary: 'Ticket limit per number of every digit lottery: 1D, 2D and each 3D / 4D tier (and whether it is checked)',
    },
    {
        method: 'put',
        path: '/api/v1/admin/number-limits',
        summary: 'Set (or with maxTickets null remove) the ticket limit per number of a lottery and game; 3D / 4D take the tier (typeId)',
        body: numberLimitBody,
    },
    { method: 'get', path: '/api/v1/admin/number-rules', summary: 'Blocked numbers and numbers limited to some people' },
    {
        method: 'post',
        path: '/api/v1/admin/number-rules',
        summary: 'Block numbers on the chosen boards (maxBuyers null), or close each after maxBuyers people per draw',
        body: numberRulesBody,
    },
    {
        method: 'post',
        path: '/api/v1/admin/number-rules/remove',
        summary: 'Unblock: remove the chosen rules',
        body: numberRulesRemoveBody,
    },
]);
export const catalogueAdminRouter = Router();
catalogueAdminRouter.use([
    '/admin/categories',
    '/admin/game-types',
    '/admin/price-tables',
    '/admin/kubera-prices',
    '/admin/number-limits',
    '/admin/number-rules',
], ...adminArea);
catalogueAdminRouter.get('/admin/number-limits', async (_req, res) => {
    sendOk(res, await listNumberLimits());
});
catalogueAdminRouter.put('/admin/number-limits', async (req, res) => {
    sendOk(res, await setNumberLimit(validate(numberLimitBody, req.body), principalOf(req)));
});
catalogueAdminRouter.get('/admin/number-rules', async (_req, res) => {
    sendOk(res, await listNumberRules());
});
catalogueAdminRouter.post('/admin/number-rules', async (req, res) => {
    sendOk(res, await saveNumberRules(validate(numberRulesBody, req.body), principalOf(req)));
});
catalogueAdminRouter.post('/admin/number-rules/remove', async (req, res) => {
    sendOk(res, await removeNumberRules(validate(numberRulesRemoveBody, req.body).ids, principalOf(req)));
});
catalogueAdminRouter.get('/admin/categories', async (req, res) => {
    sendOk(res, await listCategories(validate(categoryQuery, req.query).kind));
});
catalogueAdminRouter.post('/admin/categories', async (req, res) => {
    sendCreated(res, await createCategory(validate(categoryBody, req.body), principalOf(req)));
});
catalogueAdminRouter.patch('/admin/categories/:id', async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await renameCategory(id, validate(categoryPatch, req.body).name, principalOf(req)));
});
catalogueAdminRouter.delete('/admin/categories/:id', async (req, res) => {
    sendOk(res, await deleteCategory(validate(idParam, req.params).id, principalOf(req)));
});
catalogueAdminRouter.get('/admin/game-types', async (req, res) => {
    sendOk(res, await listGameTypes(validate(gameTypeQuery, req.query).subCategoryId));
});
catalogueAdminRouter.post('/admin/game-types', async (req, res) => {
    sendCreated(res, await createGameType(validate(gameTypeBody, req.body), principalOf(req)));
});
catalogueAdminRouter.patch('/admin/game-types/:id', async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await updateGameType(id, validate(gameTypePatch, req.body), principalOf(req)));
});
catalogueAdminRouter.delete('/admin/game-types/:id', async (req, res) => {
    sendOk(res, await deleteGameType(validate(idParam, req.params).id, principalOf(req)));
});
catalogueAdminRouter.get('/admin/price-tables', async (req, res) => {
    const query = validate(ownerQuery, req.query);
    sendOk(res, await listPriceTables(query.agentId ?? 0, query.subCategoryId));
});
catalogueAdminRouter.get('/admin/price-tables/:id', async (req, res) => {
    sendOk(res, await getPriceTable(validate(idParam, req.params).id));
});
catalogueAdminRouter.post('/admin/price-tables', async (req, res) => {
    sendCreated(res, await createPriceTable(validate(priceTableCreate, req.body), principalOf(req)));
});
catalogueAdminRouter.put('/admin/price-tables/:id', async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await updatePriceTable(id, validate(priceTableBody, req.body), principalOf(req)));
});
catalogueAdminRouter.delete('/admin/price-tables/:id', async (req, res) => {
    sendOk(res, await deletePriceTable(validate(idParam, req.params).id, principalOf(req)));
});
catalogueAdminRouter.get('/admin/kubera-prices', async (req, res) => {
    sendOk(res, await listKuberaPrices(validate(ownerQuery, req.query).agentId ?? 0));
});
catalogueAdminRouter.post('/admin/kubera-prices', async (req, res) => {
    sendCreated(res, await createKuberaPrice(validate(kuberaPriceCreate, req.body), principalOf(req)));
});
catalogueAdminRouter.patch('/admin/kubera-prices/:id', async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await updateKuberaPrice(id, validate(kuberaPricePatch, req.body), principalOf(req)));
});
catalogueAdminRouter.delete('/admin/kubera-prices/:id', async (req, res) => {
    sendOk(res, await deleteKuberaPrice(validate(idParam, req.params).id, principalOf(req)));
});
//# sourceMappingURL=catalogue-admin.routes.js.map