import { Router } from 'express';
import { z } from 'zod';
import { forbidden } from '../../common/errors.js';
import { sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import { authenticate, principalOf, requireRole } from '../../middleware/auth.js';
import { adminArea, documentRoutes } from '../admin/admin-common.js';
import { accessOfRequest } from './guard.js';
import { getDataVisibility, isSuperAdmin, setDataVisibility } from './data-visibility.js';
/**
 * Super admin "Sign-off" button in the panel header: hides all panel data from
 * every admin-panel user (the super admin too) and every agent until switched off.
 * They get HTTP 423 DATA_HIDDEN on every other admin / agent route; only these
 * routes stay open, so the super admin can switch it off again.
 */
const body = z.object({
    hidden: z
        .boolean()
        .openapi({ description: 'true = hide data from everyone, the super admin included; false = show it again' }),
});
documentRoutes('Data visibility', [
    {
        method: 'get',
        path: '/api/v1/admin/data-visibility',
        summary: 'Whether the super admin has hidden the panel data, and whether I can change it (super admin only)',
    },
    {
        method: 'put',
        path: '/api/v1/admin/data-visibility',
        summary: 'Super admin only: hide all panel data from every admin-panel user (super admin included) and every agent (HTTP 423 DATA_HIDDEN), or show it again',
        body,
    },
    {
        method: 'get',
        path: '/api/v1/agent/data-visibility',
        summary: 'Whether the super admin has hidden the panel data (agents see a notice instead of their screens)',
    },
]);
const view = async (canChange) => {
    const v = await getDataVisibility();
    return { hidden: v.hidden, canChange, updatedAt: v.updatedAt };
};
export const dataVisibilityRouter = Router();
dataVisibilityRouter.get('/admin/data-visibility', ...adminArea, async (req, res) => {
    sendOk(res, await view(isSuperAdmin(accessOfRequest(req))));
});
dataVisibilityRouter.put('/admin/data-visibility', ...adminArea, async (req, res) => {
    if (!isSuperAdmin(accessOfRequest(req)))
        throw forbidden('Only the super admin can hide or show the data');
    const { hidden } = validate(body, req.body);
    await setDataVisibility(principalOf(req), hidden);
    sendOk(res, await view(true));
});
// not behind agentOnly: the agent panel must read the status while data is hidden
dataVisibilityRouter.get('/agent/data-visibility', authenticate, requireRole('agent'), async (_req, res) => {
    sendOk(res, await view(false));
});
//# sourceMappingURL=data-visibility.routes.js.map