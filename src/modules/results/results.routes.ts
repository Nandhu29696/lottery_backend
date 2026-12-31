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
import { principalOf } from '../../middleware/auth.js';
import { accessOfRequest, adminArea } from '../access/guard.js';
import { requestResultDeclaration, runsDirectly } from '../access/approvals.service.js';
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
import { checkResult, takeResultCheck, whatIfResult, whoWouldWin } from './result-check.service.js';
import { can } from '../access/access.service.js';
import { allTickets } from '../reports/all-tickets.service.js';

/** /api/v1/admin — result declaration with automatic payout (admin / super_admin). */

const drawParam = z.object({ drawId: z.coerce.number().int().positive() });
/** Plan P3 / R5: official-source lotteries record the official draw each result comes from. */
const officialReference = z.string().trim().min(3).max(200).optional().openapi({
  description:
    'Official draw this result comes from (required for official-source lotteries); when a server-drawn result is corrected to another number: the reason (super admin only)',
});

/** Approvals plan §4 (R1): the id of the pre-check of this result (POST …/result/check). */
const checkId = z
  .string()
  .uuid()
  .optional()
  .openapi({ description: 'checkId from POST …/result/check (required while RESULT_PRECHECK_REQUIRED is on)' });
const checkAction = z.enum(['declare', 'correct']).default('declare');
const winningNumber = z.string().regex(/^\d{4}$/, 'The winning number has 4 digits');
const kuberaNumbers = z.object(
  Object.fromEntries(KUBERA_POSITIONS.map((p) => [p, z.string().regex(/^\d$/, 'One digit per position')])) as Record<
    (typeof KUBERA_POSITIONS)[number],
    z.ZodString
  >,
);

const digitBody = z.object({ winningNumber, officialReference, checkId }).openapi('DigitResultRequest');
const kuberaBody = z.object({ numbers: kuberaNumbers, officialReference, checkId }).openapi('KuberaResultRequest');
const digitCheckBody = z.object({ winningNumber, officialReference, action: checkAction });
const kuberaCheckBody = z.object({ numbers: kuberaNumbers, officialReference, action: checkAction });

const digitPreviewQuery = z.object({ winningNumber: z.string().regex(/^\d{4}$/, 'The winning number has 4 digits') });
const kuberaPreviewQuery = z.object({
  numbers: z
    .string()
    .regex(/^\d{10}$/, 'Ten digits, one per position A to J')
    .openapi({ description: 'The 10 winning digits for positions A–J, e.g. 1234567890' }),
});
const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
const errors = {
  401: { description: 'Not authenticated', ...json(ErrorResponse) },
  403: { description: 'Permission missing (results.view / results.declare / results.correct)', ...json(ErrorResponse) },
  404: { description: 'Draw or result not found', ...json(ErrorResponse) },
  409: { description: 'RESULT_EXISTS / DRAW_NOT_FINISHED / LEGACY_SETTLEMENT', ...json(ErrorResponse) },
  422: { description: 'Validation failed', ...json(ErrorResponse) },
};

for (const [path, body, label] of [
  ['/api/v1/admin/draws/{drawId}/result/check', digitCheckBody, 'digit'],
  ['/api/v1/admin/kubera-draws/{drawId}/result/check', kuberaCheckBody, 'Kubera'],
] as const) {
  registry.registerPath({
    method: 'post',
    path,
    tags: ['Admin: results'],
    security: [{ bearerAuth: [] }],
    summary: `Pre-check a ${label} result before publishing: runs every rule and shows the payout to customers and shops; returns the checkId the publish needs (valid 10 minutes, once)`,
    request: { params: drawParam, body: json(body) },
    responses: { 200: { description: 'Check passed: checkId and payout summary' }, ...errors },
  });
}

for (const [path, query, label] of [
  ['/api/v1/admin/draws/{drawId}/result/preview', digitPreviewQuery, 'digit'],
  ['/api/v1/admin/kubera-draws/{drawId}/result/preview', kuberaPreviewQuery, 'Kubera'],
] as const) {
  registry.registerPath({
    method: 'get',
    path,
    tags: ['Admin: results'],
    security: [{ bearerAuth: [] }],
    summary: `What declaring this ${label} result would pay to customers and shops, at any time, before the draw too (read-only; nothing is changed or recorded)`,
    request: { params: drawParam, query },
    responses: { 200: { description: 'Totals the declaration would pay' }, ...errors },
  });
}

for (const [path, query, label] of [
  ['/api/v1/admin/draws/{drawId}/result/preview/winners', digitPreviewQuery, 'digit'],
  ['/api/v1/admin/kubera-draws/{drawId}/result/preview/winners', kuberaPreviewQuery, 'Kubera'],
] as const) {
  registry.registerPath({
    method: 'get',
    path,
    tags: ['Admin: results'],
    security: [{ bearerAuth: [] }],
    summary: `Who would win if this ${label} result were declared: every winning ticket (customer with agent, or shop with code, bill and agent) and totals per agent and per shop (read-only, before the draw too)`,
    request: { params: drawParam, query },
    responses: { 200: { description: 'Who would win' }, ...errors },
  });
}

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
    method: 'get',
    path: base.replace('/result', '/winners'),
    ...common,
    summary: `Winning tickets of a ${label} draw: customers (with their agent) and shops (with code, bill and agent)`,
    request: { params: drawParam, query: paginationQuery },
    responses: { 200: { description: 'Winning tickets' }, ...errors },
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
resultsRouter.use('/admin', ...adminArea);

/**
 * Owner 2026-12-09: every winning ticket of a draw with whose it is: a customer (and the
 * customer's agent) or a shop (code, bill and the shop's agent). Shop tickets are listed
 * for staff who may see shops, as in Reports → Tickets → All tickets.
 */
const drawDay = (v: unknown) => {
  if (v instanceof Date) {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  return String(v).slice(0, 10);
};
for (const [kind, path, draws] of [
  ['digits', '/admin/draws', 'lotterygames'],
  ['kubera', '/admin/kubera-draws', 'kubera_lotterygames'],
] as const) {
  resultsRouter.get(`${path}/:drawId/winners`, async (req, res) => {
    const { drawId } = validate(drawParam, req.params);
    const page = validate(paginationQuery, req.query);
    const draw = (await db(draws).where('id', drawId).first('draw_date')) as { draw_date: unknown } | undefined;
    if (!draw) throw notFound('Draw not found');
    const day = drawDay(draw.draw_date);
    const access = accessOfRequest(req);
    const withShops = can(access, 'shops.view') || can(access, 'reports.finance');
    const { rows, totals, parts, meta } = await allTickets(
      kind,
      { from: day, to: day, drawId },
      page,
      withShops,
      'won',
    );
    sendOk(res, { rows, totals, parts }, meta);
  });
}

resultsRouter.get('/admin/draws/:drawId/result', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  const view = await resultView('digits', drawId, req.query);
  sendOk(res, view.data, view.meta);
});
resultsRouter.post('/admin/draws/:drawId/result', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  const { winningNumber, officialReference, checkId: check } = validate(digitBody, req.body);
  const giveBack = await takeResultCheck('digits', drawId, winningNumber, 'declare', check);
  if (!runsDirectly(accessOfRequest(req))) {
    // Phase A1: a declaration by someone who cannot approve waits for super admin approval (HTTP 202)
    const approval = await requestResultDeclaration(
      'digits',
      drawId,
      winningNumber,
      principalOf(req),
      officialReference,
    );
    return sendOk(res, { approvalRequired: true, approval }, undefined, 202);
  }
  sendCreated(res, {
    drawId,
    winningNumber,
    settlement: await withCheck(giveBack, () =>
      declareDigitResult(drawId, winningNumber, principalOf(req), officialReference),
    ),
  });
});
resultsRouter.put('/admin/draws/:drawId/result', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  const { winningNumber, officialReference, checkId: check } = validate(digitBody, req.body);
  const giveBack = await takeResultCheck('digits', drawId, winningNumber, 'correct', check);
  sendOk(res, {
    drawId,
    winningNumber,
    ...(await withCheck(giveBack, () =>
      correctDigitResult(drawId, winningNumber, principalOf(req), officialReference),
    )),
  });
});
resultsRouter.delete('/admin/draws/:drawId/result', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  sendOk(res, { drawId, ...(await deleteDigitResult(drawId, principalOf(req))) });
});

// Approvals plan §4 (R1): pre-check, then publish with its checkId
resultsRouter.post('/admin/draws/:drawId/result/check', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  const body = validate(digitCheckBody, req.body);
  sendOk(
    res,
    await checkResult('digits', drawId, body.winningNumber, body.action, principalOf(req), body.officialReference),
  );
});
resultsRouter.post('/admin/kubera-draws/:drawId/result/check', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  const body = validate(kuberaCheckBody, req.body);
  sendOk(
    res,
    await checkResult(
      'kubera',
      drawId,
      body.numbers as KuberaNumbers,
      body.action,
      principalOf(req),
      body.officialReference,
    ),
  );
});

/** Runs a publish; if it fails, the check can be used again. */
async function withCheck<T>(giveBack: () => Promise<void>, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    await giveBack();
    throw error;
  }
}

// Phase A5: payout preview (read-only) before declaring
resultsRouter.get('/admin/draws/:drawId/result/preview', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  const { winningNumber } = validate(digitPreviewQuery, req.query);
  sendOk(res, await whatIfResult('digits', drawId, winningNumber));
});
resultsRouter.get('/admin/kubera-draws/:drawId/result/preview', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  const { numbers } = validate(kuberaPreviewQuery, req.query);
  const map = Object.fromEntries(KUBERA_POSITIONS.map((p, i) => [p, numbers[i]!])) as KuberaNumbers;
  sendOk(res, await whatIfResult('kubera', drawId, map));
});

// owner 2026-12-12: who would win (names, per agent, per shop) — read-only
const seesShops = (req: Parameters<typeof accessOfRequest>[0]) => {
  const access = accessOfRequest(req);
  return can(access, 'shops.view') || can(access, 'reports.finance');
};
resultsRouter.get('/admin/draws/:drawId/result/preview/winners', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  const { winningNumber } = validate(digitPreviewQuery, req.query);
  sendOk(res, await whoWouldWin('digits', drawId, winningNumber, seesShops(req)));
});
resultsRouter.get('/admin/kubera-draws/:drawId/result/preview/winners', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  const { numbers } = validate(kuberaPreviewQuery, req.query);
  const map = Object.fromEntries(KUBERA_POSITIONS.map((p, i) => [p, numbers[i]!])) as KuberaNumbers;
  sendOk(res, await whoWouldWin('kubera', drawId, map, seesShops(req)));
});

resultsRouter.get('/admin/kubera-draws/:drawId/result', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  const view = await resultView('kubera', drawId, req.query);
  sendOk(res, view.data, view.meta);
});
resultsRouter.post('/admin/kubera-draws/:drawId/result', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  const { numbers, officialReference, checkId: check } = validate(kuberaBody, req.body);
  const giveBack = await takeResultCheck('kubera', drawId, numbers as KuberaNumbers, 'declare', check);
  if (!runsDirectly(accessOfRequest(req))) {
    const approval = await requestResultDeclaration(
      'kubera',
      drawId,
      numbers as KuberaNumbers,
      principalOf(req),
      officialReference,
    );
    return sendOk(res, { approvalRequired: true, approval }, undefined, 202);
  }
  sendCreated(res, {
    drawId,
    numbers,
    settlement: await withCheck(giveBack, () =>
      declareKuberaResult(drawId, numbers as KuberaNumbers, principalOf(req), officialReference),
    ),
  });
});
resultsRouter.put('/admin/kubera-draws/:drawId/result', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  const { numbers, officialReference, checkId: check } = validate(kuberaBody, req.body);
  const giveBack = await takeResultCheck('kubera', drawId, numbers as KuberaNumbers, 'correct', check);
  sendOk(res, {
    drawId,
    numbers,
    ...(await withCheck(giveBack, () =>
      correctKuberaResult(drawId, numbers as KuberaNumbers, principalOf(req), officialReference),
    )),
  });
});
resultsRouter.delete('/admin/kubera-draws/:drawId/result', async (req, res) => {
  const { drawId } = validate(drawParam, req.params);
  sendOk(res, { drawId, ...(await deleteKuberaResult(drawId, principalOf(req))) });
});
