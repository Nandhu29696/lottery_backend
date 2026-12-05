import { describe, expect, it } from 'vitest';
import { CASES, diffJson, isLocalUrl, mapUrls, shown } from '../../scripts/parity-replay.js';

describe('parity replay (tracker B0)', () => {
  it('finds no difference in equal answers', () => {
    const a = { status: '1', message: 'ok', data: [{ id: '5', amount: '10.00' }] };
    expect(diffJson(a, structuredClone(a))).toEqual([]);
  });

  it('reports missing and extra keys, key order, types, values and array lengths', () => {
    const php = { status: '1', message: 'ok', data: [{ id: '5' }, { id: '6' }], old: 1 };
    const node = { message: 'OK', status: 1, data: [{ id: '5' }], new: true };
    const kinds = diffJson(php, node).map((d) => `${d.kind} ${d.path}`);
    expect(kinds).toEqual(
      expect.arrayContaining([
        'missing in Node $.old',
        'extra in Node $.new',
        'key order $',
        'type $.status',
        'value $.message',
        'array length $.data',
      ]),
    );
  });

  it('hides personal data in the report', () => {
    expect(shown('mobile', '9876543210')).toBe('<hidden>');
    expect(shown('user_name', 'Ravi')).toBe('<hidden>');
    expect(shown('upi_id', 'x@okaxis')).toBe('<hidden>');
    expect(shown('amount', '10.00')).toBe('"10.00"');
    const [d] = diffJson({ mobile: '9876543210' }, { mobile: '9000000000' });
    expect(d).toMatchObject({ kind: 'value', php: '<hidden>', node: '<hidden>' });
  });

  it('rewrites PHP link prefixes before comparing', () => {
    const php = { data: [{ image: 'http://localhost:8080/chakra/admin/uploads/banners/a.png', id: '1' }] };
    const mapped = mapUrls(php, [['http://localhost:8080/chakra/admin/uploads', 'http://localhost:4000/uploads']]);
    expect(mapped).toEqual({ data: [{ image: 'http://localhost:4000/uploads/banners/a.png', id: '1' }] });
    expect(mapUrls(php, [])).toBe(php);
  });

  it('only talks to this computer', () => {
    expect(isLocalUrl('http://localhost:8080')).toBe(true);
    expect(isLocalUrl('http://127.0.0.1:4000')).toBe(true);
    expect(isLocalUrl('https://chakrayudha.in')).toBe(false);
    expect(isLocalUrl('not a url')).toBe(false);
  });

  it('never sends calls that change data or send an SMS', () => {
    const sent = CASES.filter((c) => c.kind === 'read').map((c) => c.path);
    for (const path of [
      '/login',
      '/signup',
      '/submitdigitsPrizeSelection_new',
      '/recharge_request',
      '/withdraw_request',
      '/edit_profile',
    ]) {
      expect(sent).not.toContain(path);
    }
    expect(sent.length).toBeGreaterThan(20);
  });
});
