import { describe, expect, it } from 'vitest';
import { can, roleLabel, toIdentity, type Identity } from '../../admin-ui/src/auth/identity';
import { count, date, dateTime, dayMonth, money, moneyCompact, time } from '../../admin-ui/src/lib/format';
import { niceTicks } from '../../admin-ui/src/lib/chart';
import { drawStatus } from '../../src/modules/reports/dashboard.service.js';
import { ALL_SCREENS, menuFor } from '../../admin-ui/src/navigation/menu';
import { MANAGER, FINANCE } from '../../src/db/migrations/20261117_000003_api_staff_roles.js';
import { ALL_PERMISSIONS, isPermission } from '../../src/modules/access/permissions.js';

/** Phase A3: menus, access checks and formatting of the web panel (no browser needed). */

const person = (type: Identity['type'], permissions: string[], extra: Partial<Identity> = {}): Identity => ({
  type,
  id: 1,
  name: 'Test',
  role: type === 'agent' ? 'agent' : 'staff',
  roles: [],
  permissions,
  mustChangePassword: false,
  ...extra,
});

const titles = (identity: Identity) => menuFor(identity).flatMap((g) => g.screens.map((s) => s.title));

describe('admin panel menus', () => {
  it('every screen permission exists on the server', () => {
    for (const screen of ALL_SCREENS) {
      if (Array.isArray(screen.access)) for (const p of screen.access) expect(isPermission(p), p).toBe(true);
    }
    expect(new Set(ALL_SCREENS.map((s) => s.path)).size).toBe(ALL_SCREENS.length);
  });

  it('manager, finance and super admin see their own menus', () => {
    const manager = titles(person('staff', MANAGER));
    expect(manager).toEqual(
      expect.arrayContaining(['Digit draws', 'Digit results', 'Customers', 'Banners', 'Support']),
    );
    expect(manager).not.toEqual(expect.arrayContaining(['Deposits']));
    expect(manager).not.toContain('Ticket prices');
    expect(manager).not.toContain('Staff');

    const finance = titles(person('staff', FINANCE));
    expect(finance).toEqual(
      expect.arrayContaining(['Deposits', 'Withdrawals', 'UPI accounts', 'Payments', 'Audit log']),
    );
    expect(finance).not.toContain('Banners');
    expect(finance).not.toContain('Draw times');

    const superAdmin = titles(person('admin', [...ALL_PERMISSIONS]));
    expect(superAdmin).toEqual(expect.arrayContaining(['Staff', 'Roles', 'Ticket prices', 'Background jobs']));
    expect(superAdmin).not.toContain('My customers'); // agent screens never show for admins
  });

  it('a dashboard-only admin sees only the approvals page; agents only their own menu', () => {
    expect(titles(person('admin', ['dashboard.operations']))).toEqual(['Approvals']);
    expect(titles(person('agent', []))).toEqual([
      'My customers',
      'Tickets',
      'Buyers',
      'My shops', // agent's assigned shops (2026-11-28)
      'Transactions',
      'My prices',
      'Commission',
      'Payouts',
    ]);
    expect(can(person('agent', []), ['customers.view'])).toBe(false);
    expect(can(null, 'any')).toBe(false);
  });

  it('role label and identity from the login payload', () => {
    expect(
      roleLabel(
        person('staff', [], {
          roles: [
            { id: 2, key: 'manager', name: 'Manager' },
            { id: 3, key: 'finance', name: 'Finance' },
          ],
        }),
      ),
    ).toBe('Manager + Finance');
    expect(roleLabel(person('admin', [], { role: 'super_admin' }))).toBe('Super admin');
    expect(toIdentity({ type: 'agent', id: '12', role: 'agent' })).toMatchObject({
      id: 12,
      name: 'Agent',
      permissions: [],
    });
  });
});

describe('admin panel formatting', () => {
  it('money without floating point, Indian grouping', () => {
    expect(money('1250.5')).toBe('₹1,250.50');
    expect(money('1234567.89')).toBe('₹12,34,567.89');
    expect(money('-70.00')).toBe('-₹70.00');
    expect(money('0')).toBe('₹0.00');
    expect(money('99999999999999.99')).toBe('₹9,99,99,99,99,99,999.99');
    expect(money(null)).toBe('—');
  });

  it('dates and times as the business reads them', () => {
    expect(date('2026-11-17')).toBe('17-11-2026');
    expect(time('13:05:00')).toBe('01:05 PM');
    expect(time('00:15:00')).toBe('12:15 AM');
    expect(dateTime('2026-11-17 09:30:00')).toBe('17-11-2026 09:30 AM');
  });
});

describe('dashboard helpers (phase A4)', () => {
  it('nice axis ticks cover the maximum with round steps', () => {
    expect(niceTicks(1635)).toEqual([0, 500, 1000, 1500, 2000]);
    expect(niceTicks(9)).toEqual([0, 2.5, 5, 7.5, 10]);
    expect(niceTicks(0)).toEqual([0, 1]);
  });

  it('compact money uses lakh and crore', () => {
    expect(moneyCompact('2100')).toBe('₹2,100');
    expect(moneyCompact('291736')).toBe('₹2.92L');
    expect(moneyCompact('12500000')).toBe('₹1.25Cr');
    expect(moneyCompact('100000')).toBe('₹1L');
    expect(count(123456)).toBe('1,23,456');
    expect(dayMonth('2026-11-07')).toBe('7 Nov');
  });

  it('draw status from the clock and the result', () => {
    const draw = { draw_date: '2026-11-18', start_time: '08:00:00', end_time: '12:55:00', draw_time: '13:05:00' };
    expect(drawStatus(draw, false, '2026-11-18 07:59:59')).toBe('upcoming');
    expect(drawStatus(draw, false, '2026-11-18 08:00:00')).toBe('open');
    expect(drawStatus(draw, false, '2026-11-18 12:58:00')).toBe('closed');
    expect(drawStatus(draw, false, '2026-11-18 13:05:00')).toBe('awaiting_result');
    expect(drawStatus(draw, true, '2026-11-18 13:10:00')).toBe('declared');
  });
});
