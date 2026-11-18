import { Router } from 'express';
import { z } from 'zod';
import { paginationQuery } from '../../common/pagination.js';
import { sendCreated, sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import { principalOf } from '../../middleware/auth.js';
import { dateInput, documentRoutes, idParam, adminArea, timeInput } from './admin-common.js';
import { createDigitDraw, createDrawTemplate, createKuberaDay, deleteDraw, deleteDrawTemplate, listDraws, listDrawTemplates, updateDraw, updateDrawTemplate, } from './schedule-admin.service.js';
/** /api/v1/admin — draw templates, digit draws and Kubera draws (super admin). */
const times = { startTime: timeInput, endTime: timeInput, drawTime: timeInput };
const subCategoryId = z.number().int().positive();
const templateBody = z.object({ subCategoryId, startDate: dateInput, ...times }).openapi('DrawTemplateCreate');
const templatePatch = z
    .object({ startDate: dateInput, ...times })
    .partial()
    .openapi('DrawTemplateUpdate');
const templateQuery = z.object({ subCategoryId: z.coerce.number().int().positive().optional() });
const drawBody = z.object({ subCategoryId, drawDate: dateInput, ...times }).openapi('DrawCreate');
const drawPatch = z
    .object({ drawDate: dateInput, ...times })
    .partial()
    .openapi('DrawUpdate');
const drawQuery = paginationQuery.extend({
    from: dateInput.optional(),
    to: dateInput.optional(),
    subCategoryId: z.coerce.number().int().positive().optional(),
});
const kuberaDayBody = z.object({ date: dateInput, subCategoryId: subCategoryId.optional() }).openapi('KuberaDayCreate');
documentRoutes('Admin: schedule', [
    { method: 'get', path: '/api/v1/admin/draw-templates', summary: 'Daily digit draw templates', query: templateQuery },
    {
        method: 'post',
        path: '/api/v1/admin/draw-templates',
        summary: 'Create a draw template',
        body: templateBody,
        created: true,
    },
    {
        method: 'patch',
        path: '/api/v1/admin/draw-templates/{id}',
        summary: 'Update a draw template',
        params: idParam,
        body: templatePatch,
    },
    { method: 'delete', path: '/api/v1/admin/draw-templates/{id}', summary: 'Delete a draw template', params: idParam },
    {
        method: 'get',
        path: '/api/v1/admin/draws',
        summary: 'Digit draws with result status and tickets sold',
        query: drawQuery,
    },
    { method: 'post', path: '/api/v1/admin/draws', summary: 'Create one digit draw', body: drawBody, created: true },
    {
        method: 'patch',
        path: '/api/v1/admin/draws/{id}',
        summary: 'Change date/times of a draw without a result',
        params: idParam,
        body: drawPatch,
    },
    {
        method: 'delete',
        path: '/api/v1/admin/draws/{id}',
        summary: 'Delete a draw without tickets or result',
        params: idParam,
    },
    {
        method: 'get',
        path: '/api/v1/admin/kubera-draws',
        summary: 'Kubera draws with result status and tickets sold',
        query: drawQuery,
    },
    {
        method: 'post',
        path: '/api/v1/admin/kubera-draws/generate',
        summary: 'Create the 21 Kubera draws of a date',
        body: kuberaDayBody,
        created: true,
    },
    {
        method: 'patch',
        path: '/api/v1/admin/kubera-draws/{id}',
        summary: 'Change date/times of a Kubera draw without a result',
        params: idParam,
        body: drawPatch,
    },
    {
        method: 'delete',
        path: '/api/v1/admin/kubera-draws/{id}',
        summary: 'Delete a Kubera draw without tickets or result',
        params: idParam,
    },
]);
export const scheduleAdminRouter = Router();
// Only the management routes; /admin/draws/{id}/result and /bidding keep their own (Phase 6/8) rules.
const guarded = ['/admin/draw-templates', '/admin/kubera-draws/generate'];
scheduleAdminRouter.use(guarded, ...adminArea);
scheduleAdminRouter.get(['/admin/draws', '/admin/kubera-draws'], ...adminArea);
scheduleAdminRouter.post('/admin/draws', ...adminArea);
scheduleAdminRouter.patch(['/admin/draws/:id', '/admin/kubera-draws/:id'], ...adminArea);
scheduleAdminRouter.delete(['/admin/draws/:id', '/admin/kubera-draws/:id'], ...adminArea);
scheduleAdminRouter.get('/admin/draw-templates', async (req, res) => {
    sendOk(res, await listDrawTemplates(validate(templateQuery, req.query).subCategoryId));
});
scheduleAdminRouter.post('/admin/draw-templates', async (req, res) => {
    sendCreated(res, await createDrawTemplate(validate(templateBody, req.body), principalOf(req)));
});
scheduleAdminRouter.patch('/admin/draw-templates/:id', async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await updateDrawTemplate(id, validate(templatePatch, req.body), principalOf(req)));
});
scheduleAdminRouter.delete('/admin/draw-templates/:id', async (req, res) => {
    sendOk(res, await deleteDrawTemplate(validate(idParam, req.params).id, principalOf(req)));
});
for (const kind of ['digits', 'kubera']) {
    const base = kind === 'digits' ? '/admin/draws' : '/admin/kubera-draws';
    scheduleAdminRouter.get(base, async (req, res) => {
        const query = validate(drawQuery, req.query);
        const { draws, meta } = await listDraws(kind, query, query);
        sendOk(res, draws, meta);
    });
    scheduleAdminRouter.patch(`${base}/:id`, async (req, res) => {
        const { id } = validate(idParam, req.params);
        sendOk(res, await updateDraw(kind, id, validate(drawPatch, req.body), principalOf(req)));
    });
    scheduleAdminRouter.delete(`${base}/:id`, async (req, res) => {
        sendOk(res, await deleteDraw(kind, validate(idParam, req.params).id, principalOf(req)));
    });
}
scheduleAdminRouter.post('/admin/draws', async (req, res) => {
    sendCreated(res, await createDigitDraw(validate(drawBody, req.body), principalOf(req)));
});
scheduleAdminRouter.post('/admin/kubera-draws/generate', async (req, res) => {
    const body = validate(kuberaDayBody, req.body);
    sendCreated(res, await createKuberaDay(body.date, body.subCategoryId, principalOf(req)));
});
//# sourceMappingURL=schedule-admin.routes.js.map