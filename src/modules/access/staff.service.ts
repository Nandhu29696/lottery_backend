import { createHash, randomBytes } from 'node:crypto';
import type { Knex } from 'knex';
import { z } from 'zod';
import { AppError, forbidden, notFound } from '../../common/errors.js';
import { currentDateTime } from '../../common/time.js';
import { env } from '../../config/env.js';
import {
  rolesRepository,
  staffUsersRepository,
  type ApiRolesRow,
  type ApiStaffUsersRow,
  type RoleSubjectType,
} from '../../db/repositories/access.repository.js';
import { refreshTokensRepository } from '../../db/repositories/auth.repository.js';
import { db } from '../../db/knex.js';
import { withTransaction } from '../../db/transaction.js';
import { audit, duplicate, invalidField, inUse } from '../admin/admin-common.js';
import { phpPasswordHash } from '../admin/agents-admin.service.js';
import { hashBcrypt, verifyBcrypt, verifyMd5 } from '../auth/passwords.js';
import { issueTokens, type Principal, type TokenPair } from '../auth/tokens.service.js';
import { invalidateAccess, type RoleRef } from './access.service.js';
import { ALL_PERMISSIONS, isPermission, PERMISSIONS } from './permissions.js';

/**
 * Staff accounts, admin role links, roles and own-password changes (phase A1).
 * Every change is audited; disabling an account or resetting its password ends
 * its sessions; role changes take effect within ACCESS_CACHE_SECONDS because
 * permissions are re-read on every request.
 */

export const newPasswordInput = z
  .string()
  .min(10, 'At least 10 characters')
  .max(100)
  .regex(/[A-Za-z]/, 'Use at least one letter')
  .regex(/\d/, 'Use at least one digit');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#%+=';
/** 16 characters from an unambiguous alphabet, always with a letter and a digit. */
export function generatePassword(): string {
  for (;;) {
    const candidate = [...randomBytes(16)].map((b) => ALPHABET[b % ALPHABET.length]).join('');
    if (/[A-Za-z]/.test(candidate) && /\d/.test(candidate)) return candidate;
  }
}

const roleRef = (r: ApiRolesRow): RoleRef => ({ id: r.id, key: r.role_key, name: r.name });

async function endSessions(type: string, id: number, trx: Knex.Transaction) {
  await refreshTokensRepository.revokeAllForSubject(type, String(id), currentDateTime(), trx);
}

// ---------------------------------------------------------------------------
// Own password
// ---------------------------------------------------------------------------

/**
 * Admin rows keep MD5 so the PHP panel still accepts the new password (plan D10);
 * agents keep PHP's $2y$ bcrypt; staff use bcrypt. Other sessions end and the
 * caller gets a fresh token pair.
 */
export async function changeOwnPassword(principal: Principal, current: string, next: string): Promise<TokenPair> {
  if (principal.type === 'customer') throw forbidden('Customers sign in with an OTP and have no password');
  if (current === next) throw invalidField('newPassword', 'The new password must be different');
  const wrong = () => invalidField('currentPassword', 'The current password is not correct');
  const nextHash =
    principal.type === 'admin'
      ? createHash('md5').update(next).digest('hex')
      : principal.type === 'agent'
        ? await phpPasswordHash(next)
        : await hashBcrypt(next, env.BCRYPT_ROUNDS);

  await withTransaction(async (trx) => {
    if (principal.type === 'admin') {
      const row = await trx('admin').where('id', principal.id).forUpdate().first();
      if (!row || !verifyMd5(current, row.password)) throw wrong();
      await trx('admin').where('id', principal.id).update({ password: nextHash });
    } else if (principal.type === 'agent') {
      const row = await trx('agents').where('id', principal.id).forUpdate().first();
      if (!row || !(await verifyBcrypt(current, row.password))) throw wrong();
      await trx('agents').where('id', principal.id).update({ password: nextHash });
    } else {
      const row = await trx<ApiStaffUsersRow>('api_staff_users').where('id', principal.id).forUpdate().first();
      if (!row || !(await verifyBcrypt(current, row.password_hash))) throw wrong();
      await trx('api_staff_users')
        .where('id', principal.id)
        .update({ password_hash: nextHash, must_change_password: false, updated_at: currentDateTime() });
    }
    await endSessions(principal.type, principal.id, trx);
    await audit(principal, 'auth.password.change', { type: principal.type, id: principal.id }, {}, trx);
  });
  return issueTokens(principal);
}

// ---------------------------------------------------------------------------
// At least one super admin must remain
// ---------------------------------------------------------------------------

/**
 * Counts who can still act as super admin after a change (inside the same
 * transaction): admin rows linked to the super_admin role, active staff linked
 * to it, and admin rows with role 1 that have no role links at all.
 */
async function assertSuperAdminRemains(trx: Knex.Transaction): Promise<void> {
  const superRole = await rolesRepository.findByKey('super_admin', trx);
  const linkedAdmins = superRole
    ? await trx('api_staff_roles as s')
        .join('admin as a', 'a.id', 's.subject_id')
        .where({ 's.subject_type': 'admin', 's.role_id': superRole.id })
        .count({ n: '*' })
        .first()
    : { n: 0 };
  const linkedStaff = superRole
    ? await trx('api_staff_roles as s')
        .join('api_staff_users as u', 'u.id', 's.subject_id')
        .where({ 's.subject_type': 'staff', 's.role_id': superRole.id, 'u.status': 'active' })
        .count({ n: '*' })
        .first()
    : { n: 0 };
  const unlinkedRoleOne = await trx('admin as a')
    .where('a.role', 1)
    .whereNotExists(
      trx('api_staff_roles as s').select(trx.raw('1')).where('s.subject_type', 'admin').whereRaw('s.subject_id = a.id'),
    )
    .count({ n: '*' })
    .first();
  const total = [linkedAdmins, linkedStaff, unlinkedRoleOne].reduce(
    (sum, row) => sum + Number((row as { n?: number } | undefined)?.n ?? 0),
    0,
  );
  if (total < 1) {
    throw new AppError(409, 'LAST_SUPER_ADMIN', 'At least one active super admin must remain');
  }
}

async function resolveRoles(roleIds: number[], trx: Knex.Transaction): Promise<ApiRolesRow[]> {
  const unique = [...new Set(roleIds)];
  const rows = unique.length ? await trx<ApiRolesRow>('api_roles').whereIn('id', unique) : [];
  if (rows.length !== unique.length) throw invalidField('roleIds', 'Unknown role');
  return rows;
}

// ---------------------------------------------------------------------------
// Staff accounts and admin rows
// ---------------------------------------------------------------------------

export interface StaffView {
  type: RoleSubjectType;
  id: number;
  username: string;
  name: string;
  mobile: string | null;
  email: string | null;
  status: 'active' | 'disabled';
  roles: RoleRef[];
  /** admin rows only: the legacy admin.role value (1 super admin, 2 admin) used by the PHP panel. */
  legacyRole: number | null;
  /** admin rows without role links fall back to admin.role (1 = super admin, otherwise dashboard only). */
  rolesFromLegacy: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string | null;
}

const staffView = (row: ApiStaffUsersRow, roles: ApiRolesRow[]): StaffView => ({
  type: 'staff',
  id: row.id,
  username: row.username,
  name: row.name,
  mobile: row.mobile,
  email: row.email,
  status: row.status,
  roles: roles.map(roleRef),
  legacyRole: null,
  rolesFromLegacy: false,
  mustChangePassword: Boolean(row.must_change_password),
  lastLoginAt: row.last_login_at,
  createdAt: row.created_at,
});

/** Every admin-panel account: the legacy admin rows and the staff accounts, with their roles. */
export async function listStaff(): Promise<StaffView[]> {
  const admins = await db('admin').select('id', 'username', 'role').orderBy('id');
  const staff = await staffUsersRepository.list();
  const [adminRoles, staffRoles] = await Promise.all([
    rolesRepository.rolesOfMany(
      'admin',
      admins.map((a: { id: number }) => a.id),
    ),
    rolesRepository.rolesOfMany(
      'staff',
      staff.map((s) => s.id),
    ),
  ]);
  return [
    ...admins.map((a: { id: number; username: string; role: number }) => {
      const roles = adminRoles.get(a.id) ?? [];
      return {
        type: 'admin' as const,
        id: a.id,
        username: a.username,
        name: a.username,
        mobile: null,
        email: null,
        status: 'active' as const,
        roles: roles.map(roleRef),
        legacyRole: a.role,
        rolesFromLegacy: roles.length === 0,
        mustChangePassword: false,
        lastLoginAt: null,
        createdAt: null,
      };
    }),
    ...staff.map((s) => staffView(s, staffRoles.get(s.id) ?? [])),
  ];
}

export async function getStaff(id: number): Promise<StaffView> {
  const row = await staffUsersRepository.findById(id);
  if (!row) throw notFound('Staff account not found');
  return staffView(row, await rolesRepository.rolesOf('staff', id));
}

async function assertUsernameFree(username: string, trx: Knex.Transaction) {
  const taken =
    (await trx('admin').where('username', username).first()) ||
    (await trx('api_staff_users').where('username', username).first()) ||
    (await trx('agents').where('username', username).first());
  if (taken)
    throw duplicate('USERNAME_EXISTS', 'This username is already used by an admin, staff member or agent', 'username');
}

export interface StaffCreate {
  username: string;
  name: string;
  mobile?: string | null;
  email?: string | null;
  password?: string;
  roleIds: number[];
}

/** Creates a staff account; without `password` a strong one is generated and returned ONCE. */
export async function createStaff(input: StaffCreate, actor: Principal) {
  const password = input.password ?? generatePassword();
  const passwordHash = await hashBcrypt(password, env.BCRYPT_ROUNDS);
  const id = await withTransaction(async (trx) => {
    await assertUsernameFree(input.username, trx);
    const roles = await resolveRoles(input.roleIds, trx);
    const staffId = await staffUsersRepository.create(
      {
        username: input.username,
        password_hash: passwordHash,
        name: input.name,
        mobile: input.mobile ?? null,
        email: input.email ?? null,
        status: 'active',
        must_change_password: true,
        created_by_type: actor.type,
        created_by_id: String(actor.id),
      },
      trx,
    );
    await rolesRepository.setRolesOf(
      'staff',
      staffId,
      roles.map((r) => r.id),
      actor,
      trx,
    );
    await audit(
      actor,
      'admin.staff.create',
      { type: 'api_staff_users', id: staffId },
      { after: { username: input.username, name: input.name, roles: roles.map((r) => r.role_key) } },
      trx,
    );
    return staffId;
  });
  return { staff: await getStaff(id), ...(input.password ? {} : { generatedPassword: password }) };
}

export interface StaffUpdate {
  name?: string;
  mobile?: string | null;
  email?: string | null;
  status?: 'active' | 'disabled';
  roleIds?: number[];
}

export async function updateStaff(id: number, input: StaffUpdate, actor: Principal) {
  if (actor.type === 'staff' && actor.id === id && input.status === 'disabled') {
    throw invalidField('status', 'You cannot disable your own account');
  }
  await withTransaction(async (trx) => {
    const before = await trx<ApiStaffUsersRow>('api_staff_users').where('id', id).forUpdate().first();
    if (!before) throw notFound('Staff account not found');
    const beforeRoles = await rolesRepository.rolesOf('staff', id, trx);

    const changes: Partial<ApiStaffUsersRow> = {};
    if (input.name !== undefined) changes.name = input.name;
    if (input.mobile !== undefined) changes.mobile = input.mobile;
    if (input.email !== undefined) changes.email = input.email;
    if (input.status !== undefined) changes.status = input.status;
    if (Object.keys(changes).length) {
      await staffUsersRepository.update(id, { ...changes, updated_at: currentDateTime() }, trx);
    }
    let afterRoles = beforeRoles;
    if (input.roleIds !== undefined) {
      afterRoles = await resolveRoles(input.roleIds, trx);
      await rolesRepository.setRolesOf(
        'staff',
        id,
        afterRoles.map((r) => r.id),
        actor,
        trx,
      );
    }
    if (input.status === 'disabled' && before.status !== 'disabled') await endSessions('staff', id, trx);
    await assertSuperAdminRemains(trx);
    await audit(
      actor,
      'admin.staff.update',
      { type: 'api_staff_users', id },
      {
        before: { name: before.name, status: before.status, roles: beforeRoles.map((r) => r.role_key) },
        after: { ...changes, roles: afterRoles.map((r) => r.role_key) },
      },
      trx,
    );
  });
  invalidateAccess({ type: 'staff', id });
  return getStaff(id);
}

/** New password for a staff account (given, or generated and returned ONCE); ends its sessions. */
export async function resetStaffPassword(id: number, password: string | undefined, actor: Principal) {
  const next = password ?? generatePassword();
  const hash = await hashBcrypt(next, env.BCRYPT_ROUNDS);
  await withTransaction(async (trx) => {
    const row = await trx('api_staff_users').where('id', id).forUpdate().first();
    if (!row) throw notFound('Staff account not found');
    await staffUsersRepository.update(
      id,
      { password_hash: hash, must_change_password: true, updated_at: currentDateTime() },
      trx,
    );
    await endSessions('staff', id, trx);
    await audit(actor, 'admin.staff.reset_password', { type: 'api_staff_users', id }, {}, trx);
  });
  return { staff: await getStaff(id), ...(password ? {} : { generatedPassword: next }) };
}

/**
 * Roles of a legacy admin row (the `admin` table itself is not changed). An empty
 * list removes the links: the row then falls back to admin.role (1 = super admin,
 * otherwise dashboard only).
 */
export async function setAdminRoles(adminId: number, roleIds: number[], actor: Principal) {
  await withTransaction(async (trx) => {
    const admin = await trx('admin').select('id', 'username', 'role').where('id', adminId).first();
    if (!admin) throw notFound('Admin account not found');
    const before = await rolesRepository.rolesOf('admin', adminId, trx);
    const roles = await resolveRoles(roleIds, trx);
    await rolesRepository.setRolesOf(
      'admin',
      adminId,
      roles.map((r) => r.id),
      actor,
      trx,
    );
    await assertSuperAdminRemains(trx);
    await audit(
      actor,
      'admin.admin_roles.set',
      { type: 'admin', id: adminId },
      { before: { roles: before.map((r) => r.role_key) }, after: { roles: roles.map((r) => r.role_key) } },
      trx,
    );
  });
  invalidateAccess({ type: 'admin', id: adminId });
  return (await listStaff()).find((s) => s.type === 'admin' && s.id === adminId);
}

// ---------------------------------------------------------------------------
// Roles and permissions
// ---------------------------------------------------------------------------

export function listPermissions() {
  return PERMISSIONS.map((p) => ({ key: p.key, group: p.group, description: p.description }));
}

export async function listRoles() {
  const roles = await rolesRepository.list();
  const permissions = await rolesRepository.permissionsByRole(roles.map((r) => r.id));
  const holders = await Promise.all(roles.map((r) => rolesRepository.countHolders(r.id)));
  return roles.map((r, i) => ({
    ...roleRef(r),
    description: r.description,
    system: Boolean(r.is_system),
    permissions: r.role_key === 'super_admin' ? [...ALL_PERMISSIONS] : (permissions.get(r.id) ?? []),
    allPermissions: r.role_key === 'super_admin',
    holders: holders[i],
  }));
}

function cleanPermissions(list: string[]): string[] {
  const unknown = list.filter((p) => !isPermission(p));
  if (unknown.length) throw invalidField('permissions', `Unknown permission: ${unknown.join(', ')}`);
  return [...new Set(list)];
}

export async function createRole(
  input: { key: string; name: string; description?: string | null; permissions: string[] },
  actor: Principal,
) {
  const permissions = cleanPermissions(input.permissions);
  const id = await withTransaction(async (trx) => {
    if (await rolesRepository.findByKey(input.key, trx)) {
      throw duplicate('ROLE_EXISTS', 'A role with this key already exists', 'key');
    }
    const [roleId] = await trx('api_roles').insert({
      role_key: input.key,
      name: input.name,
      description: input.description ?? null,
      is_system: false,
    });
    await rolesRepository.replacePermissions(Number(roleId), permissions, trx);
    await audit(
      actor,
      'admin.role.create',
      { type: 'api_roles', id: Number(roleId) },
      { after: { ...input, permissions } },
      trx,
    );
    return Number(roleId);
  });
  return (await listRoles()).find((r) => r.id === id);
}

export async function updateRole(
  id: number,
  input: { name?: string; description?: string | null; permissions?: string[] },
  actor: Principal,
) {
  const permissions = input.permissions === undefined ? undefined : cleanPermissions(input.permissions);
  await withTransaction(async (trx) => {
    const role = await trx<ApiRolesRow>('api_roles').where('id', id).forUpdate().first();
    if (!role) throw notFound('Role not found');
    if (role.role_key === 'super_admin' && permissions !== undefined) {
      throw inUse('ROLE_LOCKED', 'The super admin role always has every permission');
    }
    const before = (await rolesRepository.permissionsByRole([id], trx)).get(id) ?? [];
    const changes: Partial<ApiRolesRow> = {};
    if (input.name !== undefined) changes.name = input.name;
    if (input.description !== undefined) changes.description = input.description;
    if (Object.keys(changes).length) {
      await trx('api_roles')
        .where('id', id)
        .update({ ...changes, updated_at: currentDateTime() });
    }
    if (permissions !== undefined) await rolesRepository.replacePermissions(id, permissions, trx);
    await audit(
      actor,
      'admin.role.update',
      { type: 'api_roles', id },
      { before: { name: role.name, permissions: before }, after: { ...changes, permissions: permissions ?? before } },
      trx,
    );
  });
  invalidateAccess();
  return (await listRoles()).find((r) => r.id === id);
}

export async function deleteRole(id: number, actor: Principal) {
  await withTransaction(async (trx) => {
    const role = await trx<ApiRolesRow>('api_roles').where('id', id).forUpdate().first();
    if (!role) throw notFound('Role not found');
    if (role.is_system) throw inUse('ROLE_LOCKED', 'System roles cannot be deleted');
    const holders = await rolesRepository.countHolders(id, trx);
    if (holders) throw inUse('ROLE_IN_USE', 'Remove this role from every account first', { holders });
    await trx('api_roles').where('id', id).delete(); // permissions go with it (ON DELETE CASCADE)
    await audit(actor, 'admin.role.delete', { type: 'api_roles', id }, { before: { key: role.role_key } }, trx);
  });
  invalidateAccess();
  return { id, deleted: true };
}
