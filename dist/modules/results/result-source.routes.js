import { Router } from 'express';
import { z } from 'zod';
import { sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import { principalOf } from '../../middleware/auth.js';
import { adminArea, documentRoutes } from '../admin/admin-common.js';
import { drawRandomResult, drawSource, listSources, setSource } from './result-source.service.js';
/**
 * Plan P3 / R5 (CUSTOMER_AGENT_SHOP_PLAN.md §5.2, decision D6): where each lottery's
 * result comes from, and the server's random draw for house games.
 */
const drawParam = z.object({ drawId: z.coerce.number().int().positive() });
const sourceParam = z.object({
    kind: z.enum(['digits', 'kubera']),
    subCategoryId: z.coerce.number().int().positive(),
});
const sourceBody = z
    .object({
    source: z.enum(['official', 'random']),
    officialName: z.string().trim().min(2).max(100).nullish(),
    officialUrl: z.string().trim().url().max(255).nullish(),
    /** random lotteries only: declare the server-drawn number after sales close and the draw time */
    autoDeclare: z.boolean().optional(),
})
    .refine((b) => !(b.autoDeclare && b.source === 'official'), {
    path: ['autoDeclare'],
    message: 'Automatic results are only for lotteries whose number the server draws',
})
    .openapi('ResultSourceRequest');
documentRoutes('Admin: result sources', [
    {
        method: 'get',
        path: '/api/v1/admin/result-sources',
        summary: 'Every lottery with its result source (official / random)',
    },
    {
        method: 'put',
        path: '/api/v1/admin/result-sources/{kind}/{subCategoryId}',
        summary: 'Set where a lottery’s result comes from (super admin); for server-drawn lotteries, whether the worker declares it automatically after sales close and the draw time',
        params: sourceParam,
        body: sourceBody,
    },
    {
        method: 'get',
        path: '/api/v1/admin/draws/{drawId}/result/source',
        summary: 'Result source of a digit draw and its recorded draw',
        params: drawParam,
    },
    {
        method: 'get',
        path: '/api/v1/admin/kubera-draws/{drawId}/result/source',
        summary: 'Result source of a Kubera draw and its recorded draw',
        params: drawParam,
    },
    {
        method: 'post',
        path: '/api/v1/admin/draws/{drawId}/result/random-draw',
        summary: 'Draw the random number of a house-game digit draw (once; recorded)',
        params: drawParam,
    },
    {
        method: 'post',
        path: '/api/v1/admin/kubera-draws/{drawId}/result/random-draw',
        summary: 'Draw the random Kubera numbers of a draw (once; recorded)',
        params: drawParam,
    },
]);
export const resultSourceRouter = Router();
resultSourceRouter.get('/admin/result-sources', ...adminArea, async (_req, res) => {
    sendOk(res, await listSources());
});
resultSourceRouter.put('/admin/result-sources/:kind/:subCategoryId', ...adminArea, async (req, res) => {
    const { kind, subCategoryId } = validate(sourceParam, req.params);
    sendOk(res, await setSource(kind, subCategoryId, validate(sourceBody, req.body), principalOf(req)));
});
for (const [kind, base] of [
    ['digits', '/admin/draws'],
    ['kubera', '/admin/kubera-draws'],
]) {
    resultSourceRouter.get(`${base}/:drawId/result/source`, ...adminArea, async (req, res) => {
        const { drawId } = validate(drawParam, req.params);
        sendOk(res, await drawSource(kind, drawId));
    });
    resultSourceRouter.post(`${base}/:drawId/result/random-draw`, ...adminArea, async (req, res) => {
        const { drawId } = validate(drawParam, req.params);
        const drawn = await drawRandomResult(kind, drawId, principalOf(req));
        sendOk(res, drawn, undefined, drawn.alreadyDrawn ? 200 : 201);
    });
}
//# sourceMappingURL=result-source.routes.js.map