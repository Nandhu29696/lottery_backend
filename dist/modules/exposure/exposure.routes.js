import { Router } from 'express';
import { z } from 'zod';
import { sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import { adminArea, documentRoutes } from '../admin/admin-common.js';
import { drawExposure } from './exposure.service.js';
/** Plan P3 / R3: what each number of a draw would cost if it wins, against the draw's cap. */
const drawParam = z.object({ drawId: z.coerce.number().int().positive() });
documentRoutes('Admin: exposure', [
    {
        method: 'get',
        path: '/api/v1/admin/draws/{drawId}/exposure',
        summary: 'Digit draw: cap per number and the numbers that would cost most (EXPOSURE_LIMIT_MODE)',
        params: drawParam,
    },
    {
        method: 'get',
        path: '/api/v1/admin/kubera-draws/{drawId}/exposure',
        summary: 'Kubera draw: cap per number and the numbers that would cost most',
        params: drawParam,
    },
]);
export const exposureRouter = Router();
for (const [kind, base] of [
    ['digits', '/admin/draws'],
    ['kubera', '/admin/kubera-draws'],
]) {
    exposureRouter.get(`${base}/:drawId/exposure`, ...adminArea, async (req, res) => {
        const { drawId } = validate(drawParam, req.params);
        sendOk(res, await drawExposure(kind, drawId));
    });
}
//# sourceMappingURL=exposure.routes.js.map