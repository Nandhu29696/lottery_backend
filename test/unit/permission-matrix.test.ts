import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { ALL_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS, type Permission } from '../../src/modules/access/permissions.js';
import { ADMIN_ROUTE_POLICIES } from '../../src/modules/access/policy.js';

/**
 * Phase A9 — permission matrix. Runs the real `adminGuard` (the only gate in front
 * of every /api/v1/admin router) for every route of the policy table and every kind
 * of caller. No handler runs and no database is needed: the token check and the role
 * lookup are replaced by fixed callers, and a stub answers 200 when the guard lets a
 * request through. The whole matrix is kept as docs/PERMISSION_MATRIX.md — any change
 * in who can do what fails this test until the file is regenerated (`npx vitest -u`)
 * and the change is reviewed.
 */

type CallerKey = 'super' | 'manager' | 'finance' | 'both' | 'unlinked' | 'inactive' | 'agent' | 'customer';

const CALLERS: Record<CallerKey, { label: string; type: string; permissions: readonly Permission[] | null }> = {
  super: { label: 'Super admin', type: 'admin', permissions: ALL_PERMISSIONS },
  manager: { label: 'Manager', type: 'staff', permissions: DEFAULT_ROLE_PERMISSIONS.manager },
  finance: { label: 'Finance', type: 'staff', permissions: DEFAULT_ROLE_PERMISSIONS.finance },
  both: {
    label: 'Manager + Finance',
    type: 'admin',
    permissions: [...new Set([...DEFAULT_ROLE_PERMISSIONS.manager, ...DEFAULT_ROLE_PERMISSIONS.finance])],
  },
  unlinked: { label: 'Admin, no role', type: 'admin', permissions: ['dashboard.operations'] },
  inactive: { label: 'Disabled staff', type: 'staff', permissions: null },
  agent: { label: 'Agent', type: 'agent', permissions: [] },
  customer: { label: 'Customer', type: 'customer', permissions: [] },
};
const KEYS = Object.keys(CALLERS) as CallerKey[];

vi.mock('../../src/modules/auth/tokens.service.js', async (original) => ({
  ...(await original<object>()),
  // "Bearer <caller key>" stands for a valid token of that caller
  verifyAccessToken: async (token: string) => {
    const index = KEYS.indexOf(token as CallerKey);
    const caller = CALLERS[token as CallerKey];
    if (!caller) throw Object.assign(new Error('bad token'), { status: 401 });
    return { type: caller.type, id: index + 1, role: caller.type };
  },
}));
vi.mock('../../src/modules/access/access.service.js', async (original) => ({
  ...(await original<object>()),
  accessOf: async (principal: { type: string; id: number }) => {
    const caller = CALLERS[KEYS[principal.id - 1]!];
    return caller.permissions === null
      ? null
      : { type: principal.type, id: principal.id, name: caller.label, roles: [], permissions: [...caller.permissions] };
  },
}));

// super admin "Sign-off": data hidden from everyone (no database here)
const visibility = { hidden: false };
vi.mock('../../src/modules/access/data-visibility.js', async (original) => ({
  ...(await original<object>()),
  getDataVisibility: async () => ({ hidden: visibility.hidden, updatedAt: null, updatedBy: null }),
}));

const { adminGuard } = await import('../../src/modules/access/guard.js');
const { errorHandler } = await import('../../src/middleware/error-handler.js');

const app = express();
app.use(express.json());
app.use('/api/v1/admin', ...adminGuard, (_req, res) => {
  res.status(200).json({ reached: true });
});
app.use(errorHandler);

const concrete = (path: string) => path.replace(/:[A-Za-z]+/g, '1');
const call = (method: string, path: string, caller?: CallerKey) => {
  const test = (request(app) as unknown as Record<string, (url: string) => request.Test>)[method.toLowerCase()]!(
    `/api/v1${path}`,
  );
  return caller ? test.set('Authorization', `Bearer ${caller}`) : test;
};

const expected = (allow: readonly Permission[] | 'any', caller: CallerKey): number => {
  const { type, permissions } = CALLERS[caller];
  if (type !== 'admin' && type !== 'staff') return 403;
  if (permissions === null) return 401;
  return allow === 'any' || allow.some((p) => permissions.includes(p)) ? 200 : 403;
};

describe('permission matrix (every admin route × every caller)', () => {
  it('lets each caller through exactly the routes its permissions allow', async () => {
    const wrong: string[] = [];
    const rows: string[] = [];
    for (const policy of ADMIN_ROUTE_POLICIES) {
      const cells: string[] = [];
      for (const caller of KEYS) {
        const status = (await call(policy.method, concrete(policy.path), caller)).status;
        if (status !== expected(policy.allow, caller)) {
          wrong.push(`${policy.method} ${policy.path} as ${caller}: ${status}`);
        }
        cells.push(status === 200 ? '✅' : status === 401 ? '🔒' : '—');
      }
      const allow = policy.allow === 'any' ? 'any signed-in admin' : policy.allow.join(', ');
      rows.push(`| ${policy.method} | \`${policy.path}\` | ${allow} | ${cells.join(' | ')} |`);
    }
    expect(wrong).toEqual([]);

    const doc = [
      '# Admin API permission matrix',
      '',
      'Generated by `test/unit/permission-matrix.test.ts` from the route policy table',
      '(`src/modules/access/policy.ts`) and the default role permissions, by sending a request',
      'for every route and caller through the real `adminGuard`. Do not edit by hand: after a',
      'deliberate change run `npx vitest run test/unit/permission-matrix.test.ts -u` and review the diff.',
      '',
      '✅ allowed · — refused (403) · 🔒 account disabled (401). Routes not in the table are refused',
      'for everyone except the super admin (then 404). Results declared by a manager and wallet changes',
      'by finance pass this gate and then wait for super admin approval (HTTP 202).',
      '',
      `| Method | Path | Permission | ${KEYS.map((k) => CALLERS[k].label).join(' | ')} |`,
      `| --- | --- | --- | ${KEYS.map(() => ':-:').join(' | ')} |`,
      ...rows,
      '',
    ].join('\n');
    await expect(doc).toMatchFileSnapshot('../../docs/PERMISSION_MATRIX.md');
  });

  it('refuses requests without a token, and unknown routes for everyone but the super admin', async () => {
    expect((await call('GET', '/admin/dashboard')).status).toBe(401);
    for (const caller of KEYS) {
      const status = (await call('DELETE', '/admin/not-a-route', caller)).status;
      expect(status, caller).toBe(caller === 'super' ? 200 : caller === 'inactive' ? 401 : 403);
    }
  });

  it('keeps the sensitive actions with the super admin only', async () => {
    const superOnly = [
      ['POST', '/admin/approvals/1/approve'],
      ['POST', '/admin/staff'],
      ['PUT', '/admin/draws/1/result'],
      ['POST', '/admin/price-tables'],
    ] as const;
    for (const [method, path] of superOnly) {
      for (const caller of KEYS) {
        const status = (await call(method, path, caller)).status;
        expect(status === 200, `${method} ${path} as ${caller}`).toBe(caller === 'super');
      }
    }
  });

  it('while the super admin has hidden the data, refuses everyone (super admin too) with 423 except on the status route', async () => {
    visibility.hidden = true;
    try {
      for (const caller of KEYS) {
        const data = (await call('GET', '/admin/dashboard', caller)).status;
        const status = (await call('GET', '/admin/data-visibility', caller)).status;
        const expectedData = caller === 'inactive' ? 401 : caller === 'agent' || caller === 'customer' ? 403 : 423;
        expect(data, `dashboard as ${caller}`).toBe(expectedData);
        expect(status, `status as ${caller}`).toBe(expected('any', caller));
      }
    } finally {
      visibility.hidden = false;
    }
  });
});
