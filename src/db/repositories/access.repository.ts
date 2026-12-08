import { exec, type Executor } from '../executor.js';

/** api_roles, api_role_permissions, api_staff_users, api_staff_roles, api_approval_requests (migration 000003). */

export interface ApiRolesRow {
  id: number;
  role_key: string;
  name: string;
  description: string | null;
  is_system: number | boolean;
  created_at: string;
  updated_at: string;
}

export interface ApiStaffUsersRow {
  id: number;
  username: string;
  password_hash: string;
  name: string;
  mobile: string | null;
  email: string | null;
  status: 'active' | 'disabled';
  must_change_password: number | boolean;
  last_login_at: string | null;
  created_by_type: string | null;
  created_by_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApiApprovalRequestsRow {
  id: string;
  type: string;
  entity_type: string | null;
  entity_id: string | null;
  payload_json: unknown;
  reason: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  pending_key: string | null;
  requested_by_type: string;
  requested_by_id: string;
  requested_at: string;
  decided_by_type: string | null;
  decided_by_id: string | null;
  decided_at: string | null;
  decision_note: string | null;
  result_json: unknown;
}

/** Holders of roles: rows of the legacy `admin` table or of api_staff_users. */
export type RoleSubjectType = 'admin' | 'staff';

export const rolesRepository = {
  list(trx?: Executor): Promise<ApiRolesRow[]> {
    return exec(trx)<ApiRolesRow>('api_roles').orderBy('id');
  },

  findById(id: number, trx?: Executor): Promise<ApiRolesRow | undefined> {
    return exec(trx)<ApiRolesRow>('api_roles').where('id', id).first();
  },

  findByKey(key: string, trx?: Executor): Promise<ApiRolesRow | undefined> {
    return exec(trx)<ApiRolesRow>('api_roles').where('role_key', key).first();
  },

  async permissionsByRole(roleIds: number[], trx?: Executor): Promise<Map<number, string[]>> {
    const map = new Map<number, string[]>(roleIds.map((id) => [id, []]));
    if (!roleIds.length) return map;
    const rows = await exec(trx)<{ role_id: number; permission: string }>('api_role_permissions')
      .whereIn('role_id', roleIds)
      .orderBy('permission');
    for (const row of rows) map.get(row.role_id)?.push(row.permission);
    return map;
  },

  async replacePermissions(roleId: number, permissions: string[], trx: Executor): Promise<void> {
    await exec(trx)('api_role_permissions').where('role_id', roleId).delete();
    if (permissions.length) {
      await exec(trx)('api_role_permissions').insert(
        permissions.map((permission) => ({ role_id: roleId, permission })),
      );
    }
  },

  /** Roles held by one subject. */
  rolesOf(subjectType: RoleSubjectType, subjectId: number, trx?: Executor): Promise<ApiRolesRow[]> {
    return exec(trx)<ApiRolesRow>('api_roles as r')
      .join('api_staff_roles as s', 's.role_id', 'r.id')
      .where({ 's.subject_type': subjectType, 's.subject_id': subjectId })
      .select('r.*')
      .orderBy('r.id');
  },

  /** Role links of many subjects of one type, keyed by subject id. */
  async rolesOfMany(subjectType: RoleSubjectType, ids: number[], trx?: Executor): Promise<Map<number, ApiRolesRow[]>> {
    const map = new Map<number, ApiRolesRow[]>(ids.map((id) => [id, []]));
    if (!ids.length) return map;
    const rows = await exec(trx)<ApiRolesRow & { subject_id: number }>('api_roles as r')
      .join('api_staff_roles as s', 's.role_id', 'r.id')
      .where('s.subject_type', subjectType)
      .whereIn('s.subject_id', ids)
      .select('r.*', 's.subject_id')
      .orderBy('r.id');
    for (const { subject_id, ...role } of rows) map.get(Number(subject_id))?.push(role);
    return map;
  },

  async setRolesOf(
    subjectType: RoleSubjectType,
    subjectId: number,
    roleIds: number[],
    assignedBy: { type: string; id: number | string },
    trx: Executor,
  ): Promise<void> {
    await exec(trx)('api_staff_roles').where({ subject_type: subjectType, subject_id: subjectId }).delete();
    if (roleIds.length) {
      await exec(trx)('api_staff_roles').insert(
        roleIds.map((roleId) => ({
          subject_type: subjectType,
          subject_id: subjectId,
          role_id: roleId,
          assigned_by_type: assignedBy.type,
          assigned_by_id: String(assignedBy.id),
        })),
      );
    }
  },

  countHolders(roleId: number, trx?: Executor): Promise<number> {
    return exec(trx)('api_staff_roles')
      .where('role_id', roleId)
      .count({ n: '*' })
      .first()
      .then((row) => Number((row as { n?: number } | undefined)?.n ?? 0));
  },
};

export const staffUsersRepository = {
  findById(id: number, trx?: Executor): Promise<ApiStaffUsersRow | undefined> {
    return exec(trx)<ApiStaffUsersRow>('api_staff_users').where('id', id).first();
  },

  findByUsername(username: string, trx?: Executor): Promise<ApiStaffUsersRow | undefined> {
    return exec(trx)<ApiStaffUsersRow>('api_staff_users').where('username', username).first();
  },

  list(trx?: Executor): Promise<ApiStaffUsersRow[]> {
    return exec(trx)<ApiStaffUsersRow>('api_staff_users').orderBy([
      { column: 'created_at', order: 'desc' },
      { column: 'id', order: 'desc' },
    ]);
  },

  async create(row: Omit<ApiStaffUsersRow, 'id' | 'created_at' | 'updated_at' | 'last_login_at'>, trx: Executor) {
    const [id] = await exec(trx)('api_staff_users').insert(row);
    return Number(id);
  },

  update(id: number, changes: Partial<ApiStaffUsersRow>, trx?: Executor): Promise<number> {
    return exec(trx)('api_staff_users').where('id', id).update(changes);
  },
};

export const approvalsRepository = {
  findById(id: number, trx?: Executor): Promise<ApiApprovalRequestsRow | undefined> {
    return exec(trx)<ApiApprovalRequestsRow>('api_approval_requests').where('id', id).first();
  },

  async create(
    row: Pick<
      ApiApprovalRequestsRow,
      'type' | 'entity_type' | 'entity_id' | 'reason' | 'pending_key' | 'requested_by_type' | 'requested_by_id'
    > & { payload_json: string; requested_at: string },
    trx?: Executor,
  ): Promise<number> {
    const [id] = await exec(trx)('api_approval_requests').insert({ ...row, status: 'pending' });
    return Number(id);
  },

  /**
   * Moves a pending request to a final status. Returns false when it was no
   * longer pending (decided or cancelled by someone else first).
   */
  async decide(
    id: number,
    status: 'approved' | 'rejected' | 'cancelled',
    by: { type: string; id: number | string },
    at: string,
    note: string | null,
    trx?: Executor,
  ): Promise<boolean> {
    const changed = await exec(trx)('api_approval_requests')
      .where({ id, status: 'pending' })
      .update({
        status,
        pending_key: null,
        decided_by_type: by.type,
        decided_by_id: String(by.id),
        decided_at: at,
        decision_note: note,
      });
    return changed === 1;
  },

  setResult(id: number, result: unknown, trx?: Executor): Promise<number> {
    return exec(trx)('api_approval_requests')
      .where('id', id)
      .update({ result_json: JSON.stringify(result ?? null) });
  },

  async list(
    filter: { status?: string; type?: string; requestedBy?: { type: string; id: number } },
    offset: number,
    limit: number,
    trx?: Executor,
  ): Promise<[ApiApprovalRequestsRow[], number]> {
    const base = () => {
      const q = exec(trx)<ApiApprovalRequestsRow>('api_approval_requests');
      if (filter.status) q.where('status', filter.status);
      if (filter.type) q.where('type', filter.type);
      if (filter.requestedBy) {
        q.where({ requested_by_type: filter.requestedBy.type, requested_by_id: String(filter.requestedBy.id) });
      }
      return q;
    };
    const [rows, total] = await Promise.all([
      base().orderBy('id', 'desc').offset(offset).limit(limit),
      base().count({ n: '*' }).first(),
    ]);
    return [rows as ApiApprovalRequestsRow[], Number((total as { n?: number } | undefined)?.n ?? 0)];
  },

  countPending(trx?: Executor): Promise<number> {
    return exec(trx)('api_approval_requests')
      .where('status', 'pending')
      .count({ n: '*' })
      .first()
      .then((row) => Number((row as { n?: number } | undefined)?.n ?? 0));
  },
};
