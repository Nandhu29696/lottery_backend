import { Router } from 'express';
import { z } from 'zod';
import { AppError, notFound } from '../../common/errors.js';
import { money, sum } from '../../common/money.js';
import { currentDateTime, today } from '../../common/time.js';
import { validate } from '../../common/validate.js';
import { env } from '../../config/env.js';
import { digitDrawsRepository, kuberaDrawsRepository } from '../../db/repositories/schedule.repository.js';
import { KUBERA_POSITIONS } from '../../db/repositories/results.repository.js';
import { ErrorResponse, registry } from '../../docs/openapi.js';
import { purchaseLimiter } from '../../middleware/rate-limit.js';
import { authenticate, principalOf, requireRole } from '../../middleware/auth.js';
import { agentOnly } from '../admin/admin-common.js';
import { bookingWindow, drawNumber } from '../catalogue/digit-games.service.js';
import { kuberaBookingWindow } from '../catalogue/kubera-games.service.js';
import { agentIdForUser } from '../catalogue/pricing-scope.js';
import { isCustomerOf } from '../reports/accounts-reports.service.js';
import { digitUnitPrice, loadDigitPricing } from './digit-pricing.js';
import { withIdempotency } from './idempotency.js';
import { loadKuberaPricing } from './kubera-pricing.js';
import { placeDigitOrder, placeKuberaOrder } from './order.service.js';
/**
 * /api/v1/orders — customer purchases. Unlike the legacy routes, the server
 * prices every line (D3), refuses sales outside the booking window (D5) and
 * requires an Idempotency-Key (PERF-05).
 */
const POSITIONS = {
    '1D': ['A', 'B', 'C'],
    '2D': ['AB', 'BC', 'AC'],
    '3D': ['ABC'],
    '4D': ['ABCD'],
};
const DIGITS = { '1D': 1, '2D': 2, '3D': 3, '4D': 4 };
const count = z.number().int().min(1).max(env.ORDER_MAX_COUNT_PER_LINE);
const expectedTotal = z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/)
    .optional()
    .openapi({ description: 'Total shown to the user; the order is refused with 409 PRICE_CHANGED if it differs' });
const digitLine = z
    .object({
    type: z.enum(['1D', '2D', '3D', '4D']),
    position: z.string(),
    number: z.string().regex(/^\d+$/),
    count,
    priceId: z
        .number()
        .int()
        .positive()
        .optional()
        .openapi({ description: '3d_id / 4d_id of the chosen tier (3D/4D only)' }),
})
    .superRefine((line, ctx) => {
    if (!POSITIONS[line.type].includes(line.position)) {
        ctx.addIssue({
            code: 'custom',
            path: ['position'],
            message: `Position must be one of ${POSITIONS[line.type].join(', ')}`,
        });
    }
    if (line.number.length !== DIGITS[line.type]) {
        ctx.addIssue({
            code: 'custom',
            path: ['number'],
            message: `${line.type} numbers have ${DIGITS[line.type]} digit(s)`,
        });
    }
    const needsTier = line.type === '3D' || line.type === '4D';
    if (needsTier !== (line.priceId !== undefined)) {
        ctx.addIssue({
            code: 'custom',
            path: ['priceId'],
            message: needsTier ? 'priceId is required for 3D/4D' : 'priceId is only for 3D/4D',
        });
    }
});
const digitOrderBody = z
    .object({
    drawId: z.number().int().positive(),
    lines: z.array(digitLine).min(1).max(env.ORDER_MAX_LINES),
    expectedTotal,
})
    .openapi('DigitOrderRequest');
const kuberaOrderBody = z
    .object({
    drawId: z.number().int().positive(),
    lines: z
        .array(z.object({ position: z.enum(KUBERA_POSITIONS), number: z.string().regex(/^\d$/), count }))
        .min(1)
        .max(env.ORDER_MAX_LINES),
    expectedTotal,
})
    .openapi('KuberaOrderRequest');
const agentDigitOrderBody = digitOrderBody
    .extend({
    userId: z.number().int().positive().openapi({ description: 'Assigned registered customer to charge and ticket' }),
})
    .openapi('AgentDigitOrderRequest');
const agentKuberaOrderBody = kuberaOrderBody
    .extend({
    userId: z.number().int().positive().openapi({ description: 'Assigned registered customer to charge and ticket' }),
})
    .openapi('AgentKuberaOrderRequest');
const receiptSchema = z
    .object({
    transactionId: z.string(),
    drawId: z.number(),
    total: z.string(),
    ticketCount: z.number(),
    wallet: z.object({ before: z.string(), after: z.string() }),
    lines: z.array(z.record(z.string(), z.unknown())),
})
    .openapi('OrderReceipt');
const json = (schema) => ({ content: { 'application/json': { schema } } });
const idempotencyHeader = z.object({
    'idempotency-key': z.string().openapi({ example: 'b3f1c2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d' }),
});
const orderErrors = {
    401: { description: 'Not authenticated', ...json(ErrorResponse) },
    404: { description: 'Draw or customer not found', ...json(ErrorResponse) },
    409: {
        description: 'BOOKING_CLOSED / INSUFFICIENT_BALANCE / PRICE_CHANGED / IDEMPOTENCY_IN_PROGRESS',
        ...json(ErrorResponse),
    },
    422: { description: 'Validation failed', ...json(ErrorResponse) },
};
for (const [path, body, summary] of [
    ['/api/v1/orders/digits', digitOrderBody, 'Buy digit tickets (1D/2D/3D/4D) for one draw'],
    ['/api/v1/orders/kubera', kuberaOrderBody, 'Buy Kubera tickets (one or more positions, atomic)'],
]) {
    registry.registerPath({
        method: 'post',
        path,
        tags: ['Orders'],
        summary,
        security: [{ bearerAuth: [] }],
        request: { headers: idempotencyHeader, body: json(body) },
        responses: {
            201: {
                description: 'Purchased (a retry with the same Idempotency-Key replays this response)',
                ...json(z.object({ success: z.literal(true), data: receiptSchema })),
            },
            ...orderErrors,
        },
    });
}
for (const [path, body, summary] of [
    ['/api/v1/agent/sales/digits', agentDigitOrderBody, 'Sell digit tickets for an assigned customer'],
    ['/api/v1/agent/sales/kubera', agentKuberaOrderBody, 'Sell Kubera tickets for an assigned customer'],
]) {
    registry.registerPath({
        method: 'post',
        path,
        tags: ['Agent'],
        summary,
        security: [{ bearerAuth: [] }],
        request: { headers: idempotencyHeader, body: json(body) },
        responses: {
            201: {
                description: "Purchased using the assigned customer's wallet",
                ...json(z.object({ success: z.literal(true), data: receiptSchema })),
            },
            ...orderErrors,
        },
    });
}
function assertWindowOpen(window) {
    const now = currentDateTime();
    if (now < window.opensAt || now > window.closesAt) {
        throw new AppError(409, 'BOOKING_CLOSED', 'Booking is not open for this draw', window);
    }
}
function assertExpectedTotal(expected, actual) {
    if (expected !== undefined && !money(expected).equals(actual)) {
        throw new AppError(409, 'PRICE_CHANGED', 'Prices have changed, please review the order', {
            expected: money(expected).toFixed(2),
            actual: actual.toFixed(2),
        });
    }
}
export const ordersRouter = Router();
ordersRouter.use('/orders', authenticate, requireRole('customer'), purchaseLimiter);
ordersRouter.post('/orders/digits', async (req, res) => {
    const userId = principalOf(req).id;
    const body = validate(digitOrderBody, req.body);
    const result = await withIdempotency({ subjectType: 'customer', subjectId: userId, endpoint: 'orders.digits' }, req.get('idempotency-key'), body, async () => {
        const draw = await digitDrawsRepository.findById(body.drawId);
        if (!draw || draw.category !== '1')
            throw notFound('Draw not found');
        assertWindowOpen(bookingWindow({ drawDate: draw.draw_date, startTime: draw.start_time, endTime: draw.end_time }));
        const pricing = await loadDigitPricing(draw.sub_category, await agentIdForUser(userId));
        if (!pricing.customerTable)
            throw new AppError(409, 'NOT_FOR_SALE', 'This lottery is not on sale');
        const lines = body.lines.map((line, index) => {
            const unit = digitUnitPrice(pricing, line.type, line.priceId ?? null);
            if (!unit) {
                throw new AppError(422, 'VALIDATION_FAILED', 'Request validation failed', [
                    { path: `lines.${index}.priceId`, message: 'This price tier is not available for this draw' },
                ]);
            }
            return {
                type: line.type,
                position: line.position,
                number: line.number,
                count: line.count,
                amount: unit,
                priceId3d: line.type === '3D' ? line.priceId : null,
                priceId4d: line.type === '4D' ? line.priceId : null,
            };
        });
        const total = sum(lines.map((l) => l.amount.times(l.count)));
        assertExpectedTotal(body.expectedTotal, total);
        const drawNo = drawNumber(draw.id, draw.start_time, today());
        const receipt = await placeDigitOrder({
            userId,
            draw,
            drawNo,
            lines,
            charge: total,
            pricing,
            label: 'v1.orders.digits',
        });
        return {
            status: 201,
            body: {
                success: true,
                data: {
                    transactionId: receipt.transactionId,
                    drawId: draw.id,
                    drawNo,
                    total: receipt.total,
                    ticketCount: receipt.ticketCount,
                    wallet: { before: receipt.walletBefore, after: receipt.walletAfter },
                    lines: lines.map((l) => ({
                        type: l.type,
                        position: l.position,
                        number: l.number,
                        count: l.count,
                        priceId: l.priceId3d ?? l.priceId4d,
                        unitPrice: l.amount.toFixed(2),
                        lineTotal: l.amount.times(l.count).toFixed(2),
                    })),
                },
            },
        };
    });
    res.status(result.status).setHeader('Idempotent-Replayed', String(result.replayed)).json(result.body);
});
ordersRouter.post('/orders/kubera', async (req, res) => {
    const userId = principalOf(req).id;
    const body = validate(kuberaOrderBody, req.body);
    const result = await withIdempotency({ subjectType: 'customer', subjectId: userId, endpoint: 'orders.kubera' }, req.get('idempotency-key'), body, async () => {
        const draw = await kuberaDrawsRepository.findById(body.drawId);
        if (!draw)
            throw notFound('Draw not found');
        assertWindowOpen(kuberaBookingWindow({ drawDate: draw.draw_date, endTime: draw.end_time }));
        const pricing = await loadKuberaPricing(draw.sub_category, await agentIdForUser(userId));
        if (!pricing.unitPrice)
            throw new AppError(409, 'NOT_FOR_SALE', 'This lottery is not on sale');
        const unitPrice = pricing.unitPrice;
        const lines = body.lines.map((l) => ({ ...l, unitPrice }));
        const total = sum(lines.map((l) => unitPrice.times(l.count)));
        assertExpectedTotal(body.expectedTotal, total);
        const receipt = await placeKuberaOrder({ userId, draw, lines, pricing, label: 'v1.orders.kubera' });
        return {
            status: 201,
            body: {
                success: true,
                data: {
                    transactionId: receipt.transactionId,
                    drawId: draw.id,
                    total: receipt.total,
                    ticketCount: receipt.ticketCount,
                    wallet: { before: receipt.walletBefore, after: receipt.walletAfter },
                    lines: lines.map((l) => ({
                        position: l.position,
                        number: l.number,
                        count: l.count,
                        unitPrice: unitPrice.toFixed(2),
                        lineTotal: unitPrice.times(l.count).toFixed(2),
                    })),
                },
            },
        };
    });
    res.status(result.status).setHeader('Idempotent-Replayed', String(result.replayed)).json(result.body);
});
ordersRouter.post('/agent/sales/digits', ...agentOnly, purchaseLimiter, async (req, res) => {
    const agentId = principalOf(req).id;
    const body = validate(agentDigitOrderBody, req.body);
    if (!(await isCustomerOf(agentId, body.userId)))
        throw notFound('Customer not found');
    const result = await withIdempotency({ subjectType: 'agent', subjectId: agentId, endpoint: 'agent.sales.digits' }, req.get('idempotency-key'), body, async () => {
        const draw = await digitDrawsRepository.findById(body.drawId);
        if (!draw || draw.category !== '1')
            throw notFound('Draw not found');
        assertWindowOpen(bookingWindow({ drawDate: draw.draw_date, startTime: draw.start_time, endTime: draw.end_time }));
        const pricing = await loadDigitPricing(draw.sub_category, agentId);
        if (!pricing.customerTable)
            throw new AppError(409, 'NOT_FOR_SALE', 'This lottery is not on sale');
        const lines = body.lines.map((line, index) => {
            const unit = digitUnitPrice(pricing, line.type, line.priceId ?? null);
            if (!unit) {
                throw new AppError(422, 'VALIDATION_FAILED', 'Request validation failed', [
                    { path: `lines.${index}.priceId`, message: 'This price tier is not available for this draw' },
                ]);
            }
            return {
                type: line.type,
                position: line.position,
                number: line.number,
                count: line.count,
                amount: unit,
                priceId3d: line.type === '3D' ? line.priceId : null,
                priceId4d: line.type === '4D' ? line.priceId : null,
            };
        });
        const total = sum(lines.map((line) => line.amount.times(line.count)));
        assertExpectedTotal(body.expectedTotal, total);
        const receipt = await placeDigitOrder({
            userId: body.userId,
            requiredAgentId: agentId,
            actor: { type: 'agent', id: agentId },
            draw,
            drawNo: drawNumber(draw.id, draw.start_time, today()),
            lines,
            charge: total,
            pricing,
            label: 'v1.agent.sales.digits',
        });
        return {
            status: 201,
            body: {
                success: true,
                data: {
                    transactionId: receipt.transactionId,
                    drawId: draw.id,
                    total: receipt.total,
                    ticketCount: receipt.ticketCount,
                    wallet: { before: receipt.walletBefore, after: receipt.walletAfter },
                    lines: lines.map((line) => ({
                        type: line.type,
                        position: line.position,
                        number: line.number,
                        count: line.count,
                        priceId: line.priceId3d ?? line.priceId4d,
                        unitPrice: line.amount.toFixed(2),
                        lineTotal: line.amount.times(line.count).toFixed(2),
                    })),
                },
            },
        };
    });
    res.status(result.status).setHeader('Idempotent-Replayed', String(result.replayed)).json(result.body);
});
ordersRouter.post('/agent/sales/kubera', ...agentOnly, purchaseLimiter, async (req, res) => {
    const agentId = principalOf(req).id;
    const body = validate(agentKuberaOrderBody, req.body);
    if (!(await isCustomerOf(agentId, body.userId)))
        throw notFound('Customer not found');
    const result = await withIdempotency({ subjectType: 'agent', subjectId: agentId, endpoint: 'agent.sales.kubera' }, req.get('idempotency-key'), body, async () => {
        const draw = await kuberaDrawsRepository.findById(body.drawId);
        if (!draw)
            throw notFound('Draw not found');
        assertWindowOpen(kuberaBookingWindow({ drawDate: draw.draw_date, endTime: draw.end_time }));
        const pricing = await loadKuberaPricing(draw.sub_category, agentId);
        const unitPrice = pricing.unitPrice;
        if (!unitPrice)
            throw new AppError(409, 'NOT_FOR_SALE', 'This lottery is not on sale');
        const lines = body.lines.map((line) => ({ ...line, unitPrice }));
        const total = sum(lines.map((line) => line.unitPrice.times(line.count)));
        assertExpectedTotal(body.expectedTotal, total);
        const receipt = await placeKuberaOrder({
            userId: body.userId,
            requiredAgentId: agentId,
            actor: { type: 'agent', id: agentId },
            draw,
            lines,
            pricing,
            label: 'v1.agent.sales.kubera',
        });
        return {
            status: 201,
            body: {
                success: true,
                data: {
                    transactionId: receipt.transactionId,
                    drawId: draw.id,
                    total: receipt.total,
                    ticketCount: receipt.ticketCount,
                    wallet: { before: receipt.walletBefore, after: receipt.walletAfter },
                    lines: lines.map((line) => ({
                        position: line.position,
                        number: line.number,
                        count: line.count,
                        unitPrice: line.unitPrice.toFixed(2),
                        lineTotal: line.unitPrice.times(line.count).toFixed(2),
                    })),
                },
            },
        };
    });
    res.status(result.status).setHeader('Idempotent-Replayed', String(result.replayed)).json(result.body);
});
//# sourceMappingURL=orders.routes.js.map