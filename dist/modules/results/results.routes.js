import { Router } from 'express';
import { z } from 'zod';
import { notFound } from '../../common/errors.js';
import { pageMeta, paginationQuery, toOffset } from '../../common/pagination.js';
import { sendCreated, sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import { db } from '../../db/knex.js';
import { digitResultsRepository, KUBERA_POSITIONS, kuberaResultsRepository, } from '../../db/repositories/results.repository.js';
import { ErrorResponse, registry } from '../../docs/openapi.js';
import { principalOf } from '../../middleware/auth.js';
import { accessOfRequest, adminArea } from '../access/guard.js';
import { requestResultDeclaration, runsDirectly } from '../access/approvals.service.js';
import { correctDigitResult, previewResult, correctKuberaResult, declareDigitResult, declareKuberaResult, deleteDigitResult, deleteKuberaResult, listWinners, } from './results.service.js';
/** /api/v1/admin — result declaration with automatic payout (admin / super_admin). */
const drawParam = z.object({ drawId: z.coerce.number().int().positive() });
/** Plan P3 / R5: official-source lotteries record the official draw each result comes from. */
const officialReference = z
    .string()
    .trim()
    .min(3)
    .max(200)
    .optional()
    .openapi({ description: 'Official draw this result comes from (required for official-source lotteries)' });
const digitBody = z
    .object({ winningNumber: z.string().regex(/^\d{4}$/, 'The winning number has 4 digits'), officialReference })
    .openapi('DigitResultRequest');
const kuberaBody = z
    .object({
    numbers: z.object(Object.fromEntries(KUBERA_POSITIONS.map((p) => [p, z.string().regex(/^\d$/, 'One digit per position')]))),
    officialReference,
})
    .openapi('KuberaResultRequest');
const digitPreviewQuery = z.object({ winningNumber: z.string().regex(/^\d{4}$/, 'The winning number has 4 digits') });
const kuberaPreviewQuery = z.object({
    numbers: z
        .string()
        .regex(/^\d{10}$/, 'Ten digits, one per position A to J')
        .openapi({ description: 'The 10 winning digits for positions A–J, e.g. 1234567890' }),
});
const json = (schema) => ({ content: { 'application/json': { schema } } });
const errors = {
    401: { description: 'Not authenticated', ...json(ErrorResponse) },
    403: { description: 'Permission missing (results.view / results.declare / results.correct)', ...json(ErrorResponse) },
    404: { description: 'Draw or result not found', ...json(ErrorResponse) },
    409: { description: 'RESULT_EXISTS / DRAW_NOT_FINISHED / LEGACY_SETTLEMENT', ...json(ErrorResponse) },
    422: { description: 'Validation failed', ...json(ErrorResponse) },
};
for (const [path, query, label] of [
    ['/api/v1/admin/draws/{drawId}/result/preview', digitPreviewQuery, 'digit'],
    ['/api/v1/admin/kubera-draws/{drawId}/result/preview', kuberaPreviewQuery, 'Kubera'],
]) {
    registry.registerPath({
        method: 'get',
        path,
        tags: ['Admin: results'],
        security: [{ bearerAuth: [] }],
        summary: `What declaring this ${label} result would pay (read-only; nothing is changed)`,
        request: { params: drawParam, query },
        responses: { 200: { description: 'Totals the declaration would pay' }, ...errors },
    });
}
for (const [base, body, label] of [
    ['/api/v1/admin/draws/{drawId}/result', digitBody, 'digit'],
    ['/api/v1/admin/kubera-draws/{drawId}/result', kuberaBody, 'Kubera'],
]) {
    const common = { tags: ['Admin: results'], security: [{ bearerAuth: [] }] };
    registry.registerPath({
        method: 'get',
        path: base,
        ...common,
        summary: `Result, payout summary and winners of a ${label} draw`,
        request: { params: drawParam, query: paginationQuery },
        responses: { 200: { description: 'Result and winners' }, ...errors },
    });
    registry.registerPath({
        method: 'post',
        path: base,
        ...common,
        summary: `Declare a ${label} result and pay the winners (without approvals.decide: queued for super admin approval, HTTP 202)`,
        request: { params: drawParam, body: json(body) },
        responses: {
            201: { description: 'Declared and paid' },
            202: { description: 'Waiting for super admin approval: { approvalRequired: true, approval }' },
            ...errors,
            409: {
                description: 'RESULT_EXISTS / DRAW_NOT_FINISHED / LEGACY_SETTLEMENT / APPROVAL_PENDING',
                ...json(ErrorResponse),
            },
        },
    });
    registry.registerPath({
        method: 'put',
        path: base,
        ...common,
        summary: `Correct a ${label} result: reverses the previous payout and pays the new winners`,
        request: { params: drawParam, body: json(body) },
        responses: { 200: { description: 'Corrected' }, ...errors },
    });
    registry.registerPath({
        method: 'delete',
        path: base,
        ...common,
        summary: `Delete a ${label} result and reverse its payout`,
        request: { params: drawParam },
        responses: { 200: { description: 'Deleted' }, ...errors },
    });
}
async function resultView(kind, drawId, query) {
    const page = validate(paginationQuery, query);
    const result = kind === 'digits'
        ? await digitResultsRepository.findByDraw(drawId)
        : await kuberaResultsRepository.findByDraw(drawId);
    if (!result)
        throw notFound('No result declared for this draw');
    const settlement = await db('api_settlements')
        .where({ draw_kind: kind, draw_id: drawId })
        .orderBy('id', 'desc')
        .first();
    const { offset, limit } = toOffset(page);
    const [winners, total] = await listWinners(kind, drawId, offset, limit);
    return {
        data: {
            drawId,
            result: kind === 'digits'
                ? { winningNumber: result.winning_numbers }
                : {
                    numbers: Object.fromEntries(KUBERA_POSITIONS.map((p) => [
                        p,
                        result[`winning_numbers_${p.toLowerCase()}`],
                    ])),
                },
            settlement: settlement
                ? {
                    id: Number(settlement.id),
                    status: settlement.status,
                    totalWinnings: settlement.total_winnings,
                    totalAgentCommission: settlement.total_agent_commission,
                    winningLines: settlement.winning_lines,
                    winningUsers: settlement.winning_users,
                    settledAt: settlement.settled_at,
                }
                : null,
            winners,
        },
        meta: pageMeta(page, Number(total?.n ?? 0)),
    };
}
export const resultsRouter = Router();
resultsRouter.use('/admin', ...adminArea);
resultsRouter.get('/admin/draws/:drawId/result', async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    const view = await resultView('digits', drawId, req.query);
    sendOk(res, view.data, view.meta);
});
resultsRouter.post('/admin/draws/:drawId/result', async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    const { winningNumber, officialReference } = validate(digitBody, req.body);
    if (!runsDirectly(accessOfRequest(req))) {
        // Phase A1: a declaration by someone who cannot approve waits for super admin approval (HTTP 202)
        const approval = await requestResultDeclaration('digits', drawId, winningNumber, principalOf(req), officialReference);
        return sendOk(res, { approvalRequired: true, approval }, undefined, 202);
    }
    sendCreated(res, {
        drawId,
        winningNumber,
        settlement: await declareDigitResult(drawId, winningNumber, principalOf(req), officialReference),
    });
});
resultsRouter.put('/admin/draws/:drawId/result', async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    const { winningNumber, officialReference } = validate(digitBody, req.body);
    sendOk(res, {
        drawId,
        winningNumber,
        ...(await correctDigitResult(drawId, winningNumber, principalOf(req), officialReference)),
    });
});
resultsRouter.delete('/admin/draws/:drawId/result', async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    sendOk(res, { drawId, ...(await deleteDigitResult(drawId, principalOf(req))) });
});
// Phase A5: payout preview (read-only) before declaring
resultsRouter.get('/admin/draws/:drawId/result/preview', async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    const { winningNumber } = validate(digitPreviewQuery, req.query);
    sendOk(res, await previewResult('digits', drawId, winningNumber));
});
resultsRouter.get('/admin/kubera-draws/:drawId/result/preview', async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    const { numbers } = validate(kuberaPreviewQuery, req.query);
    const map = Object.fromEntries(KUBERA_POSITIONS.map((p, i) => [p, numbers[i]]));
    sendOk(res, await previewResult('kubera', drawId, map));
});
resultsRouter.get('/admin/kubera-draws/:drawId/result', async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    const view = await resultView('kubera', drawId, req.query);
    sendOk(res, view.data, view.meta);
});
resultsRouter.post('/admin/kubera-draws/:drawId/result', async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    const { numbers, officialReference } = validate(kuberaBody, req.body);
    if (!runsDirectly(accessOfRequest(req))) {
        const approval = await requestResultDeclaration('kubera', drawId, numbers, principalOf(req), officialReference);
        return sendOk(res, { approvalRequired: true, approval }, undefined, 202);
    }
    sendCreated(res, {
        drawId,
        numbers,
        settlement: await declareKuberaResult(drawId, numbers, principalOf(req), officialReference),
    });
});
resultsRouter.put('/admin/kubera-draws/:drawId/result', async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    const { numbers, officialReference } = validate(kuberaBody, req.body);
    sendOk(res, {
        drawId,
        numbers,
        ...(await correctKuberaResult(drawId, numbers, principalOf(req), officialReference)),
    });
});
resultsRouter.delete('/admin/kubera-draws/:drawId/result', async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    sendOk(res, { drawId, ...(await deleteKuberaResult(drawId, principalOf(req))) });
});
//# sourceMappingURL=results.routes.js.map