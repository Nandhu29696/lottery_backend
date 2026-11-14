import { Router } from 'express';
import { z } from 'zod';
import { notFound } from '../../common/errors.js';
import { pageMeta, paginationQuery, toOffset } from '../../common/pagination.js';
import { sendCreated, sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import { db } from '../../db/knex.js';
import {
  digitResultsRepository,
  KUBERA_POSITIONS,
  kuberaResultsRepository,
  type KuberaNumbers,
} from '../../db/repositories/results.repository.js';
import { ErrorResponse, registry } from '../../docs/openapi.js';
import { authenticate, principalOf, requireRole } from '../../middleware/auth.js';
import {
  correctDigitResult,
  correctKuberaResult,
  declareDigitResult,
  declareKuberaResult,
  deleteDigitResult,
  deleteKuberaResult,
  listWinners,
  type DrawKind,
} from './results.service.js';

/** /api/v1/admin — result declaration with automatic payout (admin / super_admin). */

const drawParam = z.object({ drawId: z.coerce.number().int().positive() });
const digitBody = z
  .object({ winningNumber: z.string().regex(/^\d{4}$/, 'The winning number has 4 digits') })
  .openapi('DigitResultRequest');
const kuberaBody = z
  .object({
    numbers: z.object(
      Object.fromEntries(
        KUBERA_POSITIONS.map((p) => [p, z.string().regex(/^\d$/, 'One digit per position')]),
      ) as Record<(typeof KUBERA_POSITIONS)[number], z.ZodString>,
    ),
  })
  .openapi('KuberaResultRequest');

const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
const errors = {
  401: { description: 'Not authenticated', ...json(ErrorResponse) },
  403: { description: 'Admins only', ...json(ErrorResponse) },
  404: { description: 'Draw or result not found', ...json(ErrorResponse) },
  409: { description: 'RESULT_EXISTS / DRAW_NOT_FINISHED / LEGACY_SETTLEMENT', ...json(ErrorResponse) },
  422: { description: 'Validation failed', ...json(ErrorResponse) },
};

for (const [base, body, label] of [
  ['/api/v1/admin/draws/{drawId}/result', digitBody, 'digit'],
  ['/api/v1/admin/kubera-draws/{drawId}/result', kuberaBody, 'Kubera'],
] as const) {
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
    summary: `Declare a ${label} result and pay the winners`,
    request: { params: drawParam, body: json(body) },
    responses: { 201: { description: 'Declared and paid' }, ...errors },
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

async function resultView(kind: DrawKind, drawId: number, query: unknown) {
  const page = validate(paginationQuery, query);
  const result =
    kind === 'digits'
      ? await digitResultsRepository.findByDraw(drawId)
      : await kuberaResultsRepository.findByDraw(drawId);
  if (!result) throw notFound('No result declared for this draw');
  const settlement = await db('api_settlements')
    .where({ draw_kind: kind, draw_id: drawId })
    .orderBy('id', 'desc')
    .first();
  const { offset, limit } = toOffset(page);
  const [winners, total] = await listWinners(kind, drawId, offset, limit);
  return {
    data: {
      drawId,
      result:
        kind === 'digits'
          ? { winningNumber: (result as { winning_numbers: string }).winning_numbers }
          : {
              numbers: Object.fromEntries(
                KUBERA_POSITIONS.map((p) => [
                  p,
                  (result as unknown as Record<string, string>)[`winning_numbers_${p.toLowerCase()}`],
                ]),
              ),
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
    meta: pageMeta(page, Number((total as { n: number } | undefined)?.n ?? 0)),
  };
}

export const resultsRouter = Router();
resultsRouter.use('/admin', authenticate, requireRole('admin', 'super_admin'));

resultsRouter.get('/admin/draws/:drawId/result', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  const view = await resultView('digits', drawId, req.query);
  sendOk(res, view.data, view.meta);
});
resultsRouter.post('/admin/draws/:drawId/result', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  const { winningNumber } = validate(digitBody, req.body);
  sendCreated(res, {
    drawId,
    winningNumber,
    settlement: await declareDigitResult(drawId, winningNumber, principalOf(req)),
  });
});
resultsRouter.put('/admin/draws/:drawId/result', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  const { winningNumber } = validate(digitBody, req.body);
  sendOk(res, { drawId, winningNumber, ...(await correctDigitResult(drawId, winningNumber, principalOf(req))) });
});
resultsRouter.delete('/admin/draws/:drawId/result', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  sendOk(res, { drawId, ...(await deleteDigitResult(drawId, principalOf(req))) });
});

resultsRouter.get('/admin/kubera-draws/:drawId/result', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  const view = await resultView('kubera', drawId, req.query);
  sendOk(res, view.data, view.meta);
});
resultsRouter.post('/admin/kubera-draws/:drawId/result', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  const { numbers } = validate(kuberaBody, req.body);
  sendCreated(res, {
    drawId,
    numbers,
    settlement: await declareKuberaResult(drawId, numbers as KuberaNumbers, principalOf(req)),
  });
});
resultsRouter.put('/admin/kubera-draws/:drawId/result', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  const { numbers } = validate(kuberaBody, req.body);
  sendOk(res, { drawId, numbers, ...(await correctKuberaResult(drawId, numbers as KuberaNumbers, principalOf(req))) });
});
resultsRouter.delete('/admin/kubera-draws/:drawId/result', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  sendOk(res, { drawId, ...(await deleteKuberaResult(drawId, principalOf(req))) });
});
