import { exec } from '../executor.js';
export const rolesRepository = {
    list(trx) {
        return exec(trx)('api_roles').orderBy('id');
    },
    findById(id, trx) {
        return exec(trx)('api_roles').where('id', id).first();
    },
    findByKey(key, trx) {
        return exec(trx)('api_roles').where('role_key', key).first();
    },
    async permissionsByRole(roleIds, trx) {
        const map = new Map(roleIds.map((id) => [id, []]));
        if (!roleIds.length)
            return map;
        const rows = await exec(trx)('api_role_permissions')
            .whereIn('role_id', roleIds)
            .orderBy('permission');
        for (const row of rows)
            map.get(row.role_id)?.push(row.permission);
        return map;
    },
    async replacePermissions(roleId, permissions, trx) {
        await exec(trx)('api_role_permissions').where('role_id', roleId).delete();
        if (permissions.length) {
            await exec(trx)('api_role_permissions').insert(permissions.map((permission) => ({ role_id: roleId, permission })));
        }
    },
    /** Roles held by one subject. */
    rolesOf(subjectType, subjectId, trx) {
        return exec(trx)('api_roles as r')
            .join('api_staff_roles as s', 's.role_id', 'r.id')
            .where({ 's.subject_type': subjectType, 's.subject_id': subjectId })
            .select('r.*')
            .orderBy('r.id');
    },
    /** Role links of many subjects of one type, keyed by subject id. */
    async rolesOfMany(subjectType, ids, trx) {
        const map = new Map(ids.map((id) => [id, []]));
        if (!ids.length)
            return map;
        const rows = await exec(trx)('api_roles as r')
            .join('api_staff_roles as s', 's.role_id', 'r.id')
            .where('s.subject_type', subjectType)
            .whereIn('s.subject_id', ids)
            .select('r.*', 's.subject_id')
            .orderBy('r.id');
        for (const { subject_id, ...role } of rows)
            map.get(Number(subject_id))?.push(role);
        return map;
    },
    async setRolesOf(subjectType, subjectId, roleIds, assignedBy, trx) {
        await exec(trx)('api_staff_roles').where({ subject_type: subjectType, subject_id: subjectId }).delete();
        if (roleIds.length) {
            await exec(trx)('api_staff_roles').insert(roleIds.map((roleId) => ({
                subject_type: subjectType,
                subject_id: subjectId,
                role_id: roleId,
                assigned_by_type: assignedBy.type,
                assigned_by_id: String(assignedBy.id),
            })));
        }
    },
    countHolders(roleId, trx) {
        return exec(trx)('api_staff_roles')
            .where('role_id', roleId)
            .count({ n: '*' })
            .first()
            .then((row) => Number(row?.n ?? 0));
    },
};
export const staffUsersRepository = {
    findById(id, trx) {
        return exec(trx)('api_staff_users').where('id', id).first();
    },
    findByUsername(username, trx) {
        return exec(trx)('api_staff_users').where('username', username).first();
    },
    list(trx) {
        return exec(trx)('api_staff_users').orderBy([
            { column: 'created_at', order: 'desc' },
            { column: 'id', order: 'desc' },
        ]);
    },
    async create(row, trx) {
        const [id] = await exec(trx)('api_staff_users').insert(row);
        return Number(id);
    },
    update(id, changes, trx) {
        return exec(trx)('api_staff_users').where('id', id).update(changes);
    },
};
export const approvalsRepository = {
    findById(id, trx) {
        return exec(trx)('api_approval_requests').where('id', id).first();
    },
    async create(row, trx) {
        const [id] = await exec(trx)('api_approval_requests').insert({ ...row, status: 'pending' });
        return Number(id);
    },
    /**
     * Moves a pending request to a final status. Returns false when it was no
     * longer pending (decided or cancelled by someone else first).
     */
    async decide(id, status, by, at, note, trx) {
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
    setResult(id, result, trx) {
        return exec(trx)('api_approval_requests')
            .where('id', id)
            .update({ result_json: JSON.stringify(result ?? null) });
    },
    async list(filter, offset, limit, trx) {
        const base = () => {
            const q = exec(trx)('api_approval_requests');
            if (filter.status)
                q.where('status', filter.status);
            if (filter.type)
                q.where('type', filter.type);
            if (filter.requestedBy) {
                q.where({ requested_by_type: filter.requestedBy.type, requested_by_id: String(filter.requestedBy.id) });
            }
            return q;
        };
        const [rows, total] = await Promise.all([
            base().orderBy('id', 'desc').offset(offset).limit(limit),
            base().count({ n: '*' }).first(),
        ]);
        return [rows, Number(total?.n ?? 0)];
    },
    countPending(trx) {
        return exec(trx)('api_approval_requests')
            .where('status', 'pending')
            .count({ n: '*' })
            .first()
            .then((row) => Number(row?.n ?? 0));
    },
};
//# sourceMappingURL=access.repository.js.map