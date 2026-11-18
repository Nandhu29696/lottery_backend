import { describe, expect, it } from 'vitest';
import { FINANCE, MANAGER } from '../../src/db/migrations/20261117_000003_api_staff_roles.js';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  isPermission,
  UNLINKED_ADMIN_PERMISSIONS,
} from '../../src/modules/access/permissions.js';
import { ADMIN_ROUTE_POLICIES, findPolicy } from '../../src/modules/access/policy.js';

/** Phase A1: the route policy table and the permission catalogue (no database needed). */
describe('access policy', () => {
  it('lists each method + path once, with known permissions only', () => {
    const keys = ADMIN_ROUTE_POLICIES.map((p) => `${p.method} ${p.path.toLowerCase()}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const policy of ADMIN_ROUTE_POLICIES) {
      expect(policy.path.startsWith('/admin/')).toBe(true);
      if (policy.allow !== 'any') {
        expect(policy.allow.length).toBeGreaterThan(0);
        for (const permission of policy.allow) expect(isPermission(permission), permission).toBe(true);
      }
    }
  });

  it('matches concrete paths like Express does', () => {
    expect(findPolicy('GET', '/admin/users/12')?.allow).toEqual(['customers.view']);
    expect(findPolicy('GET', '/admin/users.csv')?.path).toBe('/admin/users.csv');
    expect(findPolicy('GET', '/admin/USERS/12/')?.path).toBe('/admin/users/:id'); // case-insensitive, trailing slash
    expect(findPolicy('HEAD', '/admin/dashboard')?.path).toBe('/admin/dashboard');
    expect(findPolicy('POST', '/admin/draws/5/result')?.allow).toEqual(['results.declare']);
    expect(findPolicy('PUT', '/admin/draws/5/result')?.allow).toEqual(['results.correct']);
    expect(findPolicy('PATCH', '/admin/draws/5')?.allow).toEqual(['schedule.manage']);
    expect(findPolicy('GET', '/admin/approvals')?.allow).toBe('any');
  });

  it('has no policy for unknown routes (default deny)', () => {
    expect(findPolicy('GET', '/admin/unknown')).toBeUndefined();
    expect(findPolicy('DELETE', '/admin/dashboard')).toBeUndefined();
    expect(findPolicy('GET', '/admin/users/12/extra')).toBeUndefined();
  });

  it('role defaults use catalogue permissions; the migration seeded the same lists', () => {
    for (const list of [...Object.values(DEFAULT_ROLE_PERMISSIONS), UNLINKED_ADMIN_PERMISSIONS]) {
      for (const permission of list) expect(ALL_PERMISSIONS).toContain(permission);
    }
    expect([...MANAGER].sort()).toEqual([...DEFAULT_ROLE_PERMISSIONS.manager].sort());
    expect([...FINANCE].sort()).toEqual([...DEFAULT_ROLE_PERMISSIONS.finance].sort());
  });

  it('keeps the decided split: approvals and staff only for the super admin', () => {
    const { manager, finance } = DEFAULT_ROLE_PERMISSIONS;
    for (const sensitive of ['approvals.decide', 'staff.manage', 'results.correct', 'catalogue.manage'] as const) {
      expect(manager).not.toContain(sensitive);
      expect(finance).not.toContain(sensitive);
    }
    expect(manager).toContain('results.declare'); // runs only after approval
    expect(finance).toContain('customers.wallet'); // runs only after approval
    expect(manager).not.toContain('dashboard.finance');
  });
});
