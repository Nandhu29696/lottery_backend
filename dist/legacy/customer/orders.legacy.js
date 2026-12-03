import { purchaseLimiter } from '../../middleware/rate-limit.js';
import { Router } from 'express';
import { AppError } from '../../common/errors.js';
import { legacyMoney, sum } from '../../common/money.js';
import { sendLegacy } from '../../common/response.js';
import { currentDateTime, currentTime, normalizeTime } from '../../common/time.js';
import { env } from '../../config/env.js';
import { usersRepository } from '../../db/repositories/identity.repository.js';
import { digitDrawsRepository, kuberaDrawsRepository } from '../../db/repositories/schedule.repository.js';
import { logActivity } from '../../logging/activity.js';
import { bookingWindow } from '../../modules/catalogue/digit-games.service.js';
import { kuberaBookingWindow } from '../../modules/catalogue/kubera-games.service.js';
import { digitUnitPrice, loadDigitPricing } from '../../modules/orders/digit-pricing.js';
import { loadKuberaPricing } from '../../modules/orders/kubera-pricing.js';
import { placeDigitOrder, placeKuberaOrder } from '../../modules/orders/order.service.js';
/**
 * Customer-app purchase endpoints (PHP Auth controller), JSON bodies.
 * Behaviour matches PHP, with three deliberate hardenings (plan §1.6 D4/D13):
 *  - every purchase runs in one locked DB transaction (no double spend);
 *  - a request with no ticket lines, or a non-positive total, is rejected
 *    (PHP debited the wallet without recording tickets);
 *  - state lottery purchases are refused (PHP debited the wallet and stored nothing).
 * Server-side repricing (D3) and the booking cut-off (D5) apply only when
 * FIX_SERVER_SIDE_PRICING / FIX_DIGIT_BOOKING_CUTOFF are on.
 */
export const legacyOrdersRouter = Router();
/** PHP empty(): '', '0', 0, null, undefined, false, [] and {} are empty. */
function phpEmpty(value) {
    if (value === undefined || value === null || value === false || value === '' || value === '0' || value === 0)
        return true;
    if (Array.isArray(value))
        return value.length === 0;
    if (typeof value === 'object')
        return Object.keys(value).length === 0;
    return false;
}
/** PHP (float) cast then MySQL INT column: rounds to the nearest integer. */
const toCount = (value, fallback) => Math.round(legacyMoney(value === undefined || value === null ? fallback : value).toNumber());
const toPriceId = (value) => {
    if (value === undefined || value === null || value === '')
        return null;
    const parsed = Number.parseInt(String(value), 10);
    return Number.isFinite(parsed) ? parsed : 0;
};
const isWindowOpen = (window) => {
    const now = currentDateTime();
    return now >= window.opensAt && now <= window.closesAt;
};
const isOpen = (draw) => isWindowOpen(bookingWindow({ drawDate: draw.draw_date, startTime: draw.start_time, endTime: draw.end_time }));
// ---------------------------------------------------------------------------
// PHP submitdigitsPrizeSelection_new
// ---------------------------------------------------------------------------
legacyOrdersRouter.all('/submitdigitsPrizeSelection_new', purchaseLimiter, async (req, res) => {
    const fail = (message) => sendLegacy(res, { status: false, message });
    const data = (req.body ?? {});
    const selections = data.prizeSelections?.Numbers;
    if (phpEmpty(data.userId) ||
        phpEmpty(data.drawnNo) ||
        phpEmpty(data.prizeSelections) ||
        phpEmpty(data.ticket_id) ||
        phpEmpty(data.total_amount)) {
        return fail('Invalid input');
    }
    const userId = Number(data.userId);
    const user = Number.isInteger(userId) ? await usersRepository.findById(userId) : undefined;
    if (!user)
        return fail('User not found');
    const draw = await digitDrawsRepository.findById(Number(data.ticket_id));
    if (!draw)
        return fail('Ticket not found');
    if (env.FIX_DIGIT_BOOKING_CUTOFF && !isOpen(draw))
        return fail('Booking is closed for this draw');
    const agentId = user.agent_id ? Number(user.agent_id) : 0;
    const pricing = await loadDigitPricing(draw.sub_category, agentId);
    // Flatten prizeSelections.Numbers[type][position][] exactly like the PHP loops.
    const lines = [];
    const serverPrices = [];
    if (selections && typeof selections === 'object') {
        for (const [type, positions] of Object.entries(selections)) {
            if (!positions || typeof positions !== 'object')
                continue;
            for (const [position, entries] of Object.entries(positions)) {
                if (!Array.isArray(entries))
                    continue;
                for (const entry of entries) {
                    const number = entry?.number;
                    if (number === undefined || number === null || number === '' || number === 0)
                        continue;
                    const count = toCount(entry.count, 1);
                    const line = {
                        type,
                        position,
                        number: String(number),
                        count,
                        amount: legacyMoney(entry.amount ?? 0),
                        priceId3d: toPriceId(entry['3d_id']),
                        priceId4d: toPriceId(entry['4d_id']),
                    };
                    const priceId = type === '3D' ? line.priceId3d : type === '4D' ? line.priceId4d : null;
                    const unit = ['1D', '2D', '3D', '4D'].includes(type)
                        ? digitUnitPrice(pricing, type, priceId)
                        : null;
                    serverPrices.push((unit ?? line.amount).times(count));
                    lines.push(line);
                }
            }
        }
    }
    if (!lines.length)
        return fail('Invalid input');
    const serverTotal = sum(serverPrices);
    const clientTotal = legacyMoney(data.total_amount);
    if (!clientTotal.equals(serverTotal)) {
        logActivity({
            action: 'ticket.purchase.price_mismatch',
            status: 'failure',
            actor: { type: 'customer', id: userId },
            entity: { type: 'lotterygames', id: draw.id },
            details: {
                clientTotal: clientTotal.toFixed(2),
                serverTotal: serverTotal.toFixed(2),
                enforced: env.FIX_SERVER_SIDE_PRICING,
            },
        });
    }
    const charge = env.FIX_SERVER_SIDE_PRICING ? serverTotal : clientTotal;
    if (!charge.greaterThan(0))
        return fail('Invalid input');
    try {
        await placeDigitOrder({
            userId,
            draw,
            drawNo: String(data.drawnNo),
            lines,
            charge,
            pricing,
            label: 'legacy.submitdigitsPrizeSelection_new',
        });
    }
    catch (error) {
        if (error instanceof AppError && error.code === 'INSUFFICIENT_BALANCE')
            return fail('Insufficient wallet amount');
        if (error instanceof AppError && (error.code === 'ACCOUNT_PENDING' || error.code === 'ACCOUNT_REJECTED'))
            return fail(error.message);
        if (error instanceof AppError && error.statusCode === 404)
            return fail('User not found');
        throw error;
    }
    sendLegacy(res, { status: true, message: 'Ticket purchased successfully' });
});
// ---------------------------------------------------------------------------
// PHP add_kubera_tickets (one position per call)
// ---------------------------------------------------------------------------
legacyOrdersRouter.all('/add_kubera_tickets', purchaseLimiter, async (req, res) => {
    const fail = (message) => sendLegacy(res, { status: false, message });
    const data = (req.body ?? {});
    if (phpEmpty(data.userId) ||
        phpEmpty(data.selected_position) ||
        data.number === '' ||
        phpEmpty(data.count) ||
        phpEmpty(data.game_id) ||
        phpEmpty(data.amount)) {
        return fail('Invalid input');
    }
    if (!/^\d+$/.test(String(data.number ?? ''))) {
        sendLegacy(res, { status: 0, message: 'Number must contain only digits' });
        return;
    }
    const draw = await kuberaDrawsRepository.findById(Number(data.game_id));
    if (!draw)
        return fail('No Game Found');
    // PHP compares the time of day only (a draw on another date is judged by its time).
    const closed = env.FIX_DIGIT_BOOKING_CUTOFF
        ? !isWindowOpen(kuberaBookingWindow({ drawDate: draw.draw_date, endTime: draw.end_time }))
        : currentTime() > normalizeTime(draw.end_time);
    if (closed)
        return fail('The game has ended/Not Started.');
    const userId = Number(data.userId);
    const user = Number.isInteger(userId) ? await usersRepository.findById(userId) : undefined;
    if (!user)
        return fail('User not found');
    const agentId = user.agent_id ? Number(user.agent_id) : 0;
    const pricing = await loadKuberaPricing(draw.sub_category, agentId);
    const count = toCount(data.count, 1);
    const unitPrice = env.FIX_SERVER_SIDE_PRICING && pricing.unitPrice ? pricing.unitPrice : legacyMoney(data.amount);
    if (count <= 0 || !unitPrice.greaterThan(0))
        return fail('Invalid input');
    try {
        await placeKuberaOrder({
            userId,
            draw,
            lines: [{ position: String(data.selected_position), number: String(data.number), count, unitPrice }],
            pricing,
            label: 'legacy.add_kubera_tickets',
        });
    }
    catch (error) {
        if (error instanceof AppError && error.code === 'INSUFFICIENT_BALANCE')
            return fail('Insufficient wallet balance');
        if (error instanceof AppError && (error.code === 'ACCOUNT_PENDING' || error.code === 'ACCOUNT_REJECTED'))
            return fail(error.message);
        throw error;
    }
    sendLegacy(res, { status: true, message: 'Ticket purchased successfully!' });
});
// ---------------------------------------------------------------------------
// PHP submitstatePrizeSelection — refused (see header); validation messages kept.
// ---------------------------------------------------------------------------
legacyOrdersRouter.all('/submitstatePrizeSelection', purchaseLimiter, async (req, res) => {
    const data = (req.body ?? {});
    if (phpEmpty(data.userId) ||
        phpEmpty(data.drawnNo) ||
        phpEmpty(data.prizeSelections) ||
        typeof data.prizeSelections !== 'object' ||
        phpEmpty(data.ticket_id) ||
        data.totalAmount === undefined) {
        sendLegacy(res, { status: false, message: 'Invalid input' });
        return;
    }
    const user = await usersRepository.findById(Number(data.userId));
    if (!user) {
        sendLegacy(res, { status: false, message: 'Ticket not found' });
        return;
    }
    sendLegacy(res, { status: false, message: 'State lottery is not available' });
});
//# sourceMappingURL=orders.legacy.js.map