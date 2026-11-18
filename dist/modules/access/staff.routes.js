import { Router } from 'express';
import { z } from 'zod';
import { sendCreated, sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import { principalOf } from '../../middleware/auth.js';
import { adminArea, documentRoutes, idParam } from '../admin/admin-common.js';
import { createRole, createStaff, deleteRole, getStaff, listPermissions, listRoles, listStaff, newPasswordInput, resetStaffPassword, setAdminRoles, updateRole, updateStaff, } from './staff.service.js';
/** /api/v1/admin — staff accounts, roles and permissions (permission staff.manage; phase A1). */
const roleIds = z.array(z.number().int().positive()).max(20);
const optionalText = (max) => z.string().trim().max(max).nullable().optional();
const staffCreate = z
    .object({
    username: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9._-]{3,50}$/, '3-50 letters, digits, dot, dash or underscore'),
    name: z.string().trim().min(2).max(100),
    mobile: z
        .string()
        .trim()
        .regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number')
        .nullable()
        .optional(),
    email: z.email().max(150).nullable().optional(),
    password: newPasswordInput.optional().openapi({ description: 'Leave out to generate one (returned once)' }),
    roleIds: roleIds.min(1, 'Give at least one role'),
})
    .openapi('StaffCreate');
const staffPatch = z
    .object({
    name: z.string().trim().min(2).max(100).optional(),
    mobile: z
        .string()
        .trim()
        .regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number')
        .nullable()
        .optional(),
    email: z.email().max(150).nullable().optional(),
    status: z.enum(['active', 'disabled']).optional(),
    roleIds: roleIds.min(1, 'Give at least one role').optional(),
})
    .openapi('StaffUpdate');
const passwordReset = z
    .object({
    password: newPasswordInput.optional().openapi({ description: 'Leave out to generate one (returned once)' }),
})
    .openapi('StaffPasswordReset');
const adminRoles = z
    .object({
    roleIds: roleIds.openapi({ description: 'Empty list = back to admin.role (1 super admin, else dashboard only)' }),
})
    .openapi('AdminRolesUpdate');
const permissionList = z.array(z.string().trim().min(1).max(60)).max(100);
const roleCreate = z
    .object({
    key: z
        .string()
        .trim()
        .regex(/^[a-z][a-z0-9_]{2,49}$/, 'Lower-case letters, digits and underscores, starting with a letter'),
    name: z.string().trim().min(2).max(100),
    description: optionalText(255),
    permissions: permissionList,
})
    .openapi('RoleCreate');
const rolePatch = z
    .object({
    name: z.string().trim().min(2).max(100).optional(),
    description: optionalText(255),
    permissions: permissionList.optional(),
})
    .openapi('RoleUpdate');
documentRoutes('Admin: staff and roles', [
    { method: 'get', path: '/api/v1/admin/permissions', summary: 'Every permission, grouped for the role editor' },
    { method: 'get', path: '/api/v1/admin/roles', summary: 'Roles with their permissions and number of holders' },
    { method: 'post', path: '/api/v1/admin/roles', summary: 'Create a role', body: roleCreate, created: true },
    {
        method: 'patch',
        path: '/api/v1/admin/roles/{id}',
        summary: 'Rename a role or replace its permissions (super admin role: name only)',
        params: idParam,
        body: rolePatch,
    },
    {
        method: 'delete',
        path: '/api/v1/admin/roles/{id}',
        summary: 'Delete a role nobody holds (system roles cannot be deleted)',
        params: idParam,
    },
    {
        method: 'get',
        path: '/api/v1/admin/staff',
        summary: 'All admin-panel accounts: admin rows (type admin) and staff accounts (type staff), with roles',
    },
    {
        method: 'post',
        path: '/api/v1/admin/staff',
        summary: 'Create a staff account (manager, finance …); a generated password is returned once',
        body: staffCreate,
        created: true,
    },
    { method: 'get', path: '/api/v1/admin/staff/{id}', summary: 'One staff account', params: idParam },
    {
        method: 'patch',
        path: '/api/v1/admin/staff/{id}',
        summary: 'Edit name, contact, status or roles (disabling ends the sessions)',
        params: idParam,
        body: staffPatch,
    },
    {
        method: 'post',
        path: '/api/v1/admin/staff/{id}/reset-password',
        summary: 'Set a new password (or generate one, returned once); ends the sessions',
        params: idParam,
        body: passwordReset,
    },
    {
        method: 'put',
        path: '/api/v1/admin/admins/{id}/roles',
        summary: 'Roles of an admin-table account (the admin table itself is not changed)',
        params: idParam,
        body: adminRoles,
    },
]);
export const staffAdminRouter = Router();
staffAdminRouter.use(['/admin/permissions', '/admin/roles', '/admin/staff', '/admin/admins'], ...adminArea);
staffAdminRouter.get('/admin/permissions', (_req, res) => {
    sendOk(res, listPermissions());
});
staffAdminRouter.get('/admin/roles', async (_req, res) => {
    sendOk(res, await listRoles());
});
staffAdminRouter.post('/admin/roles', async (req, res) => {
    sendCreated(res, await createRole(validate(roleCreate, req.body), principalOf(req)));
});
staffAdminRouter.patch('/admin/roles/:id', async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await updateRole(id, validate(rolePatch, req.body), principalOf(req)));
});
staffAdminRouter.delete('/admin/roles/:id', async (req, res) => {
    sendOk(res, await deleteRole(validate(idParam, req.params).id, principalOf(req)));
});
staffAdminRouter.get('/admin/staff', async (_req, res) => {
    sendOk(res, await listStaff());
});
staffAdminRouter.post('/admin/staff', async (req, res) => {
    sendCreated(res, await createStaff(validate(staffCreate, req.body), principalOf(req)));
});
staffAdminRouter.get('/admin/staff/:id', async (req, res) => {
    sendOk(res, await getStaff(validate(idParam, req.params).id));
});
staffAdminRouter.patch('/admin/staff/:id', async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await updateStaff(id, validate(staffPatch, req.body), principalOf(req)));
});
staffAdminRouter.post('/admin/staff/:id/reset-password', async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await resetStaffPassword(id, validate(passwordReset, req.body ?? {}).password, principalOf(req)));
});
staffAdminRouter.put('/admin/admins/:id/roles', async (req, res) => {
    const { id } = validate(idParam, req.params);
    sendOk(res, await setAdminRoles(id, validate(adminRoles, req.body).roleIds, principalOf(req)));
});
//# sourceMappingURL=staff.routes.js.map