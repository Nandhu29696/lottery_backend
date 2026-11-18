/** Who is signed in (login response `staff`, or GET /auth/session). No React here — unit-tested. */

export interface RoleRef {
  id: number;
  key: string;
  name: string;
}

export interface Identity {
  type: 'admin' | 'staff' | 'agent';
  id: number;
  name: string;
  /** coarse token role: super_admin, admin, staff or agent */
  role: string;
  roles: RoleRef[];
  permissions: string[];
  mustChangePassword: boolean;
}

/** A menu item or page is allowed by ANY of these permissions, or for agents only. */
export type Access = readonly string[] | 'agent' | 'any';

export const isAgent = (identity: Identity | null) => identity?.type === 'agent';

export function can(identity: Identity | null, access: Access): boolean {
  if (!identity) return false;
  if (access === 'any') return true;
  if (access === 'agent') return identity.type === 'agent';
  if (identity.type === 'agent') return false;
  return access.some((permission) => identity.permissions.includes(permission));
}

/** "Super admin", "Manager + Finance", "Agent" — for the top bar. */
export function roleLabel(identity: Identity): string {
  if (identity.type === 'agent') return 'Agent';
  if (identity.roles.length) return identity.roles.map((r) => r.name).join(' + ');
  return identity.role === 'super_admin' ? 'Super admin' : 'Admin (dashboard only)';
}

/** Normalises the login / session payloads into an Identity. */
export function toIdentity(raw: Record<string, unknown>): Identity {
  const type = raw.type as Identity['type'];
  return {
    type,
    id: Number(raw.id),
    name: typeof raw.name === 'string' && raw.name ? raw.name : type === 'agent' ? 'Agent' : 'Admin',
    role: String(raw.role ?? type),
    roles: Array.isArray(raw.roles) ? (raw.roles as RoleRef[]) : [],
    permissions: Array.isArray(raw.permissions) ? (raw.permissions as string[]) : [],
    mustChangePassword: raw.mustChangePassword === true,
  };
}
