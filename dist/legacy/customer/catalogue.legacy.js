import { Router } from 'express';
import { DateTime } from 'luxon';
import { sendLegacy } from '../../common/response.js';
import { BUSINESS_ZONE, today } from '../../common/time.js';
import { listActiveBanners, pickUpiAccount, contentPage } from '../../modules/content/content.service.js';
import { hasUpcomingDigitDraws, listActiveDigitGames, listDigitDrawTimings, } from '../../modules/catalogue/digit-games.service.js';
import { castUnsigned, findActiveKuberaGame } from '../../modules/catalogue/kubera-games.service.js';
import { agentIdForUser } from '../../modules/catalogue/pricing-scope.js';
import { getStateLotteryDraws, listStateLotteryGames } from '../../modules/catalogue/state-lottery.service.js';
/**
 * PHP Auth controller catalogue endpoints. PHP (mysqli) returned every DB value
 * as a string, so values are stringified here; `null` stays `null`.
 * These routes trust `user_id` from the request, exactly like PHP (plan D2).
 */
export const legacyCatalogueRouter = Router();
const str = (value) => (value === null || value === undefined ? null : String(value));
const userIdOf = (req) => {
    const raw = req.body?.user_id ?? req.query.user_id;
    const id = Number(raw);
    return Number.isInteger(id) && id > 0 ? id : null;
};
/** PHP date('H:i', strtotime($time)) */
const hhmm = (time) => time.slice(0, 5);
/** PHP date('d-m-Y', strtotime($date)) */
const dmy = (date) => /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date.slice(8, 10)}-${date.slice(5, 7)}-${date.slice(0, 4)}` : date;
// PHP getBanners
legacyCatalogueRouter.all('/getBanners', async (_req, res) => {
    const banners = await listActiveBanners();
    if (!banners.length) {
        sendLegacy(res, { status: '0', message: 'No banners found' });
        return;
    }
    sendLegacy(res, {
        status: '1',
        message: 'Successfully fetched banners',
        banner_list: banners.map((b) => ({ id: String(b.id), bannerImage: b.image })),
    });
});
// PHP getDigitGames (POST user_id)
legacyCatalogueRouter.all('/getDigitGames', async (req, res) => {
    const agentId = await agentIdForUser(userIdOf(req));
    if (!(await hasUpcomingDigitDraws(agentId))) {
        sendLegacy(res, { status: '0', message: 'No Digit Games found' });
        return;
    }
    const games = await listActiveDigitGames(agentId);
    if (!games.length) {
        sendLegacy(res, { status: '0', message: 'No active Digit Games found' });
        return;
    }
    sendLegacy(res, {
        status: '1',
        message: 'Digit Games Found',
        digitgame_list: games.map((g) => ({
            game_id: String(g.drawId),
            id: String(g.priceTableId),
            sub_category_id: g.subCategoryId,
            name: g.name,
            '1D': { ticket_price: g.oneD.ticketPrice, win_amount: g.oneD.winAmount },
            '2D': { ticket_price: g.twoD.ticketPrice, win_amount: g.twoD.winAmount },
            '3D': g.threeD.map((t) => ({
                '3d_id': String(t.priceId),
                name: t.name,
                ticket_price: t.ticketPrice,
                winning_amounts: t.winAmounts,
            })),
            '4D': g.fourD.map((t) => ({
                '4d_id': String(t.priceId),
                name: t.name,
                ticket_price: t.ticketPrice,
                winning_amounts: t.winAmounts,
            })),
        })),
    });
});
// PHP get_digitgame_details (POST id = sub-category id)
legacyCatalogueRouter.all('/get_digitgame_details', async (req, res) => {
    const id = Number(req.body?.id);
    if (!id) {
        sendLegacy(res, { status: '0', message: 'Game ID is required' });
        return;
    }
    const draws = await listDigitDrawTimings(id);
    if (!draws.length) {
        sendLegacy(res, { status: '0', message: 'No valid games found' });
        return;
    }
    const first = draws[0];
    const category = first.category === '1' ? '3D and 4D' : first.category === '2' ? 'State Lottery' : 'Unknown';
    // PHP: $g['id'] . date('dmYHi', strtotime($g['start_time'])) — strtotime() of a bare time uses TODAY's date.
    const todayDmy = DateTime.fromISO(today(), { zone: BUSINESS_ZONE }).toFormat('ddMMyyyy');
    sendLegacy(res, {
        status: '1',
        message: 'Successfully Retrieved',
        id: String(first.drawId),
        category,
        'Digits timings list': draws.map((d) => ({
            ticket_id: String(d.drawId),
            timeId: String(d.drawId),
            time: hhmm(d.endTime),
            start_time: hhmm(d.startTime),
            end_time: hhmm(d.drawTime),
            date: d.drawDate === '0000-00-00' ? dmy(today()) : dmy(d.drawDate),
            drawnNo: `${d.drawId}${todayDmy}${d.startTime.slice(0, 2)}${d.startTime.slice(3, 5)}`,
        })),
    });
});
// PHP get_kubera_active_games (POST user_id)
legacyCatalogueRouter.all('/get_kubera_active_games', async (req, res) => {
    const agentId = await agentIdForUser(userIdOf(req));
    const game = await findActiveKuberaGame(agentId);
    if (!game) {
        sendLegacy(res, { status: false, message: 'No games Found!' });
        return;
    }
    const d = game.draw;
    sendLegacy(res, {
        status: true,
        message: 'Kubera games fetched successfully!',
        data: [
            {
                id: str(d.id),
                category: str(d.category),
                sub_category: str(d.sub_category),
                draw_date: str(d.draw_date),
                draw_time: str(d.draw_time),
                start_time: str(d.start_time),
                end_time: str(d.end_time),
                created_at: str(d.created_at),
                agent_id: str(game.priceAgentId),
                price_amount: castUnsigned(game.priceAmount),
                win_amount: castUnsigned(game.winAmount),
            },
        ],
    });
});
// PHP getStateLotteryGame
legacyCatalogueRouter.all('/getStateLotteryGame', async (_req, res) => {
    const games = await listStateLotteryGames();
    if (!games.length) {
        sendLegacy(res, { status: '0', message: 'No State Lottery Game found' });
        return;
    }
    sendLegacy(res, {
        status: '1',
        message: 'Successfully Logged in',
        statelotterygame_list: games.map((g) => ({
            id: String(g.id),
            sub_category_id: str(g.category),
            sub_category_name: str(g.sub_category),
            'Minimum Bit Amount': str(g.min_bit_amount),
            'Max Bit 1D': str(g.max_bit_1d),
            'Max Bit 2D': str(g.max_bit_2d),
            'Max Bit 3D': str(g.max_bit_3d),
            'Max Bit 4D': str(g.max_bit_4d),
        })),
    });
});
// PHP get_statelottery_details (POST id = sub-category id)
legacyCatalogueRouter.all('/get_statelottery_details', async (req, res) => {
    const id = Number(req.body?.id);
    if (!id) {
        sendLegacy(res, { status: '0', message: 'Game ID is required' });
        return;
    }
    const result = await getStateLotteryDraws(id);
    if (!result) {
        sendLegacy(res, { status: '0', message: 'Invalid Game ID' });
        return;
    }
    sendLegacy(res, {
        status: '1',
        message: 'Successfully Retrieved',
        id: String(result.first.id),
        category: str(result.first.category),
        'State Lottery timings list': result.upcoming.map((g) => ({
            ticket_id: String(g.id),
            timeId: String(g.id),
            time: g.draw_time,
            date: dmy(g.draw_date),
            drawnNo: `${g.id}${dmy(g.draw_date).replace(/-/g, '')}${g.draw_time.slice(0, 2)}${g.draw_time.slice(3, 5)}`,
        })),
    });
});
// PHP get_upi_details (GET)
legacyCatalogueRouter.all('/get_upi_details', async (_req, res) => {
    const account = await pickUpiAccount();
    if (!account) {
        sendLegacy(res, { status: 'error', message: 'UPI details not found' });
        return;
    }
    sendLegacy(res, {
        status: 'success',
        message: 'UPI details fetched successfully',
        current_slot: account.slot,
        account_id: String(account.id),
        name: account.name,
        upiId: account.upi_id,
        upi_qr_code: account.qrCodeUrl,
    });
});
// PHP terms / legal_policy views (WebView). `privacy_policy_url` did not exist in PHP
// (the app's privacy WebView got a 404); it now serves the privacy page.
const html = (page) => (_req, res) => {
    res.status(200).type('text/html; charset=utf-8').send(contentPage(page));
};
legacyCatalogueRouter.all('/terms', html('terms'));
legacyCatalogueRouter.all('/legal_policy', html('legal'));
legacyCatalogueRouter.all('/privacy_policy_url', html('privacy'));
//# sourceMappingURL=catalogue.legacy.js.map