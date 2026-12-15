import { describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import { paymentAccountStatus } from '../../src/modules/wallet/payment-accounts.service.js';

/** UPI routing: which accounts customers may be sent to for a new deposit. */
describe('paymentAccountStatus', () => {
  const base = { enabled: 1, dailyLimit: '1000.00', acceptedToday: '0.00', pendingAmount: '0.00' };

  it('receives while there is room after approved and waiting deposits', () => {
    expect(paymentAccountStatus({ ...base, acceptedToday: '300.00', pendingAmount: '200.00' })).toEqual({
      status: 'receiving',
      availableForNew: '500.00',
    });
  });

  it('is skipped once approved deposits reach the limit', () => {
    expect(paymentAccountStatus({ ...base, acceptedToday: '1000.00' })).toEqual({
      status: 'limit_reached',
      availableForNew: '0.00',
    });
  });

  it('is skipped when waiting deposits would fill the rest, without passing the limit', () => {
    expect(paymentAccountStatus({ ...base, acceptedToday: '600.00', pendingAmount: '450.00' })).toEqual({
      status: 'limit_reserved',
      availableForNew: '0.00',
    });
    // less room than the smallest deposit allowed is as good as full
    const nearlyFull = (1000 - env.DEPOSIT_MIN_AMOUNT / 2).toFixed(2);
    expect(paymentAccountStatus({ ...base, acceptedToday: nearlyFull }).status).toBe('limit_reserved');
  });

  it('reports a switched-off account as disabled first', () => {
    expect(paymentAccountStatus({ ...base, enabled: 0, acceptedToday: '1000.00' }).status).toBe('disabled');
  });
});
