import { cache } from '../../common/cache.js';
import { rolesRepository, staffUsersRepository, type ApiRolesRow } from '../../db/repositories/access.repository.js';
import { adminRepository } from '../../db/repositories/identity.repository.js';
import type { Principal } from '../auth/tokens.service.js';
import { ALL_PERMISSIONS, isPermission, UNLINKED_ADMIN_PERMISSIONS, type Permission } from './permissions.js';

/**
 * What an admin-panel user may do, re-read from the database on every request
 * (cached for ACCESS_CACHE_SECONDS). A role change, a disabled account or a
 * deleted admin row therefore takes effect within seconds — without waiting for
 * the access token (15 min) to expire. Changes made through the API clear the
 * cache of this process at once.
 */

export const ACCESS_CACHE_SECONDS = 10;

export interface RoleRef {
  id: number;
  key: string;
  name: string;
}

export interface Access {
  type: 'admin' | 'staff';
  id: number;
  name: string;
  roles: RoleRef[];
  permissions: Permission[];
}

const roleRef = (r: ApiRolesRow): RoleRef => ({ id: r.id, key: r.role_key, name: r.name });

async function permissionsOf(roles: ApiRolesRow[]): Promise<Permission[]> {
  if (roles.some((r) => r.role_key === 'super_admin')) return [...ALL_PERMISSIONS];
  const byRole = await rolesRepository.permissionsByRole(roles.map((r) => r.id));
  const union = new Set<Permission>();
  for (const list of byRole.values()) for (const p of list) if (isPermission(p)) union.add(p);
  return ALL_PERMISSIONS.filter((p) => union.has(p)); // stable, catalogue order
}

async function load(type: 'admin' | 'staff', id: number): Promise<Access | null> {
  if (type === 'admin') {
    const admin = await adminRepository.findById(id);
    if (!admin) return null;
    const roles = await rolesRepository.rolesOf('admin', id);
    if (roles.length) {
      return { type, id, name: admin.username, roles: roles.map(roleRef), permissions: await permissionsOf(roles) };
    }
    // No role link: same meaning as before phase A1 (and as the PHP sidebar).
    if (admin.role === 1) {
      const superAdmin = await rolesRepository.findByKey('super_admin');
      return {
        type,
        id,
        name: admin.username,
        roles: [superAdmin ? roleRef(superAdmin) : { id: 0, key: 'super_admin', name: 'Super admin' }],
        permissions: [...ALL_PERMISSIONS],
      };
    }
    return { type, id, name: admin.username, roles: [], permissions: [...UNLINKED_ADMIN_PERMISSIONS] };
  }

  const staff = await staffUsersRepository.findById(id);
  if (!staff || staff.status !== 'active') return null;
  const roles = await rolesRepository.rolesOf('staff', id);
  return { type, id, name: staff.name, roles: roles.map(roleRef), permissions: await permissionsOf(roles) };
}

/** Access of an admin / staff principal; null = account gone or disabled. Other principals: null. */
export function accessOf(principal: Pick<Principal, 'type' | 'id'>): Promise<Access | null> {
  if (principal.type !== 'admin' && principal.type !== 'staff') return Promise.resolve(null);
  const type = principal.type;
  return cache.getOrLoad(`access:${type}:${principal.id}`, ACCESS_CACHE_SECONDS, () => load(type, principal.id));
}

/** Clears cached access (one subject, or everyone after a role's permissions change). */
export function invalidateAccess(subject?: { type: string; id: number }): void {
  cache.invalidate(subject ? `access:${subject.type}:${subject.id}` : 'access:');
}

export const can = (access: Access | null | undefined, permission: Permission): boolean =>
  !!access && access.permissions.includes(permission);
