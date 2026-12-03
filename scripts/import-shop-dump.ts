/**
 * Tracker P4-S0 (PENDING_WORK_PLAN.md §2): import the old shop system's data from its
 * database export into this database's own tables.
 *
 *   npx tsx scripts/import-shop-dump.ts <u726773703_lottery.sql>            dry run: report only
 *   npx tsx scripts/import-shop-dump.ts <u726773703_lottery.sql> --apply    write (needs the owner's go)
 *
 * Reads the export as text (it is never loaded into a database). Writes only api_* tables:
 * regions, areas and shops (keyed by legacy_id), and the old draws and tickets as history
 * (api_shop_history_*). Repeating it changes nothing that is already there. PHP tables
 * are never written. The report (docs/SHOP_IMPORT_REPORT.md) holds no mobile numbers or
 * device ids.
 *
 * Owner decisions of 2026-12-03 (PENDING_WORK_PLAN.md §2.4):
 * - S0-a: lines of shop ids found nowhere are kept under inactive placeholders;
 * - S0-b: shops only in shops_backup are imported inactive;
 * - S0-c: winnings are imported as recorded; a shop whose winnings exceed 10× its sales
 *   is flagged in its status reason (old shop 6) for checking against PHP's own report;
 * - D10: each region's 1D/2D/3D/4D price that differs from the old admin table becomes a
 *   region price override (api_shop_price_overrides), on the live admin tier of the same
 *   lottery and type. A region price 5× the admin price or more (the ₹1,000 4D tier) is
 *   held for confirmation, and a type with no live tier is reported, not written.
 *   Overrides already present (e.g. set by staff) are never changed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = process.argv[2];
const apply = process.argv.includes('--apply');
if (!file || file.startsWith('--')) {
  console.error('usage: npx tsx scripts/import-shop-dump.ts <shop export .sql> [--apply]');
  process.exit(2);
}

// ---------------------------------------------------------------------------
// Reading the export
// ---------------------------------------------------------------------------

type Row = Record<string, string | null>;
const WANTED = new Set([
  'shops',
  'shops_backup',
  'region',
  'area',
  'lotterygames',
  'kubera_lotterygames',
  'draw_results',
  'kubera_draw_results',
  'digits_prizeselection',
  'kubera_prizeselection',
  '3d_lottery',
  '3d_price_selections',
  '4d_price_selections',
  '3d_4d_types',
  'kubera_tickets',
]);

function parse(text: string): Record<string, Row[]> {
  const data: Record<string, Row[]> = {};
  for (const m of text.matchAll(/INSERT INTO `([^`]+)` \(([^)]*)\) VALUES\s*([\s\S]*?);\n/g)) {
    const table = m[1]!;
    if (!WANTED.has(table)) continue;
    const cols = m[2]!.split(',').map((c) => c.trim().replace(/`/g, ''));
    const body = m[3]!;
    let i = 0;
    while (i < body.length) {
      while (i < body.length && body[i] !== '(') i++;
      if (i >= body.length) break;
      i++;
      const values: (string | null)[] = [];
      let cur = '';
      let inString = false;
      let quoted = false;
      for (; i < body.length; i++) {
        const ch = body[i]!;
        if (inString) {
          if (ch === '\\') {
            const next = body[i + 1]!;
            cur += next === 'n' ? '\n' : next === 'r' ? '\r' : next === '0' ? '' : next;
            i++;
            continue;
          }
          if (ch === "'") {
            if (body[i + 1] === "'") {
              cur += "'";
              i++;
              continue;
            }
            inString = false;
            continue;
          }
          cur += ch;
        } else if (ch === "'") {
          inString = true;
          quoted = true;
        } else if (ch === ',' || ch === ')') {
          const v = cur.trim();
          values.push(!quoted && v === 'NULL' ? null : v);
          cur = '';
          quoted = false;
          if (ch === ')') break;
        } else cur += ch;
      }
      const row: Row = {};
      cols.forEach((c, k) => (row[c] = values[k] ?? null));
      (data[table] ??= []).push(row);
      i++;
    }
  }
  return data;
}

const src = parse(readFileSync(file, 'utf8'));
const rows = (t: string) => src[t] ?? [];
const num = (v: string | null | undefined) => Number(v ?? 0) || 0;
const validDate = (v: string | null | undefined) => (v && !v.startsWith('0000') ? v : null);

// ---------------------------------------------------------------------------
// Mapping
// ---------------------------------------------------------------------------

const problems: string[] = [];
const NO_REGION = 0;

const regions = rows('region').map((r) => ({ legacyId: num(r.id), name: (r.region_name ?? '').trim() }));
const areas = rows('area').map((a) => ({
  legacyId: num(a.id),
  regionLegacyId: num(a.region_id),
  name: (a.area_name ?? '').trim(),
}));

interface ShopPlan {
  legacyId: number;
  name: string;
  mobile: string;
  deviceId: string;
  code: string;
  regionLegacyId: number;
  areaLegacyId: number;
  status: 0 | 1;
  reason: string | null;
  source: 'shops' | 'shops_backup' | 'unknown';
}

const current = rows('shops');
const currentIds = new Set(current.map((s) => num(s.id)));
const backupOnly = rows('shops_backup').filter((s) => !currentIds.has(num(s.id)));
const toShop = (s: Row, source: 'shops' | 'shops_backup'): ShopPlan => ({
  legacyId: num(s.id),
  name: (s.shop_name ?? '').trim() || `Shop ${s.id}`,
  mobile: (s.mobile ?? '').replace(/\D/g, ''),
  deviceId: (s.unique_id ?? '').trim(),
  code: (s.unique_name ?? '').trim().toUpperCase(),
  regionLegacyId: num(s.region_id),
  areaLegacyId: num(s.area_id),
  status: source === 'shops' && num(s.status) === 1 ? 1 : 0,
  reason:
    source === 'shops_backup'
      ? 'Removed in the old system'
      : num(s.status) === 1
        ? null
        : 'Not active in the old system',
  source,
});
const shops: ShopPlan[] = [
  ...current.map((s) => toShop(s, 'shops')),
  ...backupOnly.map((s) => toShop(s, 'shops_backup')),
];

const lineOwners = new Set(
  [...rows('digits_prizeselection'), ...rows('kubera_prizeselection')].map((l) => num(l.user_id)),
);
const known = new Set(shops.map((s) => s.legacyId));
for (const id of [...lineOwners].filter((id) => !known.has(id)).sort((a, b) => a - b)) {
  shops.push({
    legacyId: id,
    name: `Unknown shop (old id ${id})`,
    mobile: '',
    deviceId: '',
    code: '',
    regionLegacyId: NO_REGION,
    areaLegacyId: 0,
    status: 0,
    reason: 'Not found in the old system; kept for its ticket history',
    source: 'unknown',
  });
}

// mobile and code must be unique among imported shops; inactive duplicates get a marker that cannot sign in
const seenMobile = new Map<string, number>();
const seenCode = new Map<string, number>();
for (const s of [...shops].sort((a, b) => b.status - a.status || a.legacyId - b.legacyId)) {
  if (!/^\d{10}$/.test(s.mobile) || seenMobile.has(s.mobile)) {
    if (s.mobile && s.source !== 'unknown') {
      problems.push(
        `Shop old id ${s.legacyId}: mobile missing, invalid or used by old id ${seenMobile.get(s.mobile) ?? '—'}; imported without a usable mobile`,
      );
    }
    s.mobile = `L${String(s.legacyId).padStart(9, '0')}`;
    s.status = 0;
  }
  seenMobile.set(s.mobile, s.legacyId);
  if (!s.code || seenCode.has(s.code)) {
    if (s.code)
      problems.push(
        `Shop old id ${s.legacyId}: code ${s.code} already used by old id ${seenCode.get(s.code)}; given X${s.legacyId}`,
      );
    s.code = `X${s.legacyId}`.slice(0, 3);
  }
  seenCode.set(s.code, s.legacyId);
}

// draws referenced by tickets, with their results
const digitLines = rows('digits_prizeselection');
const kuberaLines = rows('kubera_prizeselection');
const digitDraws = new Map(rows('lotterygames').map((d) => [num(d.id), d]));
const kuberaDraws = new Map(rows('kubera_lotterygames').map((d) => [num(d.id), d]));
const digitResults = new Map(rows('draw_results').map((r) => [num(r.game_name), (r.winning_numbers ?? '').trim()]));
const kuberaResults = new Map(
  rows('kubera_draw_results').map((r) => [
    num(r.game_name),
    'ABCDEFGHIJ'
      .split('')
      .map((p) => `${p}=${(r[`winning_numbers_${p.toLowerCase()}`] ?? '').trim()}`)
      .join(','),
  ]),
);
const usedDigit = new Set(digitLines.map((l) => num(l.ticket_id)));
const usedKubera = new Set(kuberaLines.map((l) => num(l.game_id)));
const missingDigit = [...usedDigit].filter((id) => !digitDraws.has(id));
const missingKubera = [...usedKubera].filter((id) => !kuberaDraws.has(id));
if (missingDigit.length)
  problems.push(`${missingDigit.length} digit draws used by tickets are missing from the export`);
if (missingKubera.length)
  problems.push(`${missingKubera.length} Kubera draws used by tickets are missing from the export`);

// ---------------------------------------------------------------------------
// Report figures
// ---------------------------------------------------------------------------

const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sumOf = (lines: Row[], key: string) => lines.reduce((a, l) => a + num(l[key]), 0);
const byShop = new Map<number, { lines: number; sales: number; winnings: number }>();
for (const l of [...digitLines, ...kuberaLines]) {
  const e = byShop.get(num(l.user_id)) ?? { lines: 0, sales: 0, winnings: 0 };
  e.lines += 1;
  e.sales += num(l.amount);
  e.winnings += num(l.winning_amount);
  byShop.set(num(l.user_id), e);
}

// S0-c: flag shops whose recorded winnings are far above their sales
const flagged: number[] = [];
for (const s of shops) {
  const f = byShop.get(s.legacyId);
  if (f && f.sales > 0 && f.winnings > 10 * f.sales) {
    flagged.push(s.legacyId);
    const note = `Check: old data shows winnings ₹${money(f.winnings)} on sales ₹${money(f.sales)}`;
    s.reason = (s.reason ? `${s.reason}. ${note}` : note).slice(0, 200);
  }
}

// D10: region prices that differ from the admin table (region 0)
interface RegionPrice {
  regionLegacyId: number;
  subCategoryId: number;
  game: '1D' | '2D' | '3D' | '4D';
  typeId: number | null;
  typeName: string;
  adminPrice: number;
  regionPrice: number;
  held: boolean;
}
const regionPrices: RegionPrice[] = [];
const tables = rows('3d_lottery');
const types = new Map(rows('3d_4d_types').map((t) => [num(t.id), (t.type_name ?? '').trim()]));
const adminTable = new Map(tables.filter((t) => num(t.region_id) === 0).map((t) => [num(t.category), t]));
const priceDiffs: string[] = [];
for (const t of tables.filter((x) => num(x.region_id) !== 0)) {
  const admin = adminTable.get(num(t.category));
  for (const g of ['1D', '2D'] as const) {
    const p = num(t[`${g}_price`]);
    const a = num(admin?.[`${g}_price`]);
    if (admin && p !== a) {
      priceDiffs.push(`| region ${t.region_id} | lottery ${t.category} | ${g} | ${a} | ${p} |`);
      regionPrices.push({
        regionLegacyId: num(t.region_id),
        subCategoryId: num(t.category),
        game: g,
        typeId: null,
        typeName: g,
        adminPrice: a,
        regionPrice: p,
        held: p >= 5 * a,
      });
    }
  }
}
const tierRows = [
  ...rows('3d_price_selections').map((r) => ({ ...r, g: '3D' })),
  ...rows('4d_price_selections').map((r) => ({ ...r, g: '4D' })),
];
const tableById = new Map(tables.map((t) => [num(t.id), t]));
const adminTier = new Map<string, number>();
for (const r of tierRows) {
  const t = tableById.get(num(r.lottery_id));
  if (t && num(t.region_id) === 0)
    adminTier.set(`${r.g}|${t.category}|${types.get(num(r.type_id))}`, num(r.ticket_price));
}
for (const r of tierRows) {
  const t = tableById.get(num(r.lottery_id));
  if (!t || num(t.region_id) === 0) continue;
  const k = `${r.g}|${t.category}|${types.get(num(r.type_id))}`;
  const a = adminTier.get(k);
  if (a !== undefined && a !== num(r.ticket_price)) {
    priceDiffs.push(
      `| region ${t.region_id} | lottery ${t.category} | ${r.g} ${types.get(num(r.type_id))} | ${a} | ${num(r.ticket_price)} |`,
    );
    regionPrices.push({
      regionLegacyId: num(t.region_id),
      subCategoryId: num(t.category),
      game: r.g as '3D' | '4D',
      typeId: num(r.type_id),
      typeName: `${r.g} ${types.get(num(r.type_id))}`,
      adminPrice: a,
      regionPrice: num(r.ticket_price),
      held: num(r.ticket_price) >= 5 * a,
    });
  }
}
const overrideOutcome: string[] = [];

const report = [
  '# Shop data import — report',
  '',
  `Generated ${new Date().toISOString().slice(0, 10)} by \`scripts/import-shop-dump.ts\` (${apply ? '**applied**' : 'dry run: nothing written'}) from \`${path.basename(file)}\`. No mobile numbers or device ids are shown. Tracker P4-S0, PENDING_WORK_PLAN.md §2.`,
  '',
  '| | Count |',
  '| --- | --- |',
  `| Regions | ${regions.length} (+1 inactive "No region (old system)") |`,
  `| Areas | ${areas.length} |`,
  `| Shops: current | ${current.length} (active ${current.filter((s) => num(s.status) === 1).length}) |`,
  `| Shops: only in shops_backup (imported inactive) | ${backupOnly.length} |`,
  `| Shops: ids found nowhere (inactive placeholders) | ${shops.filter((s) => s.source === 'unknown').length} |`,
  `| Device id length of current shops (R-E5) | ${JSON.stringify(
    current.reduce<Record<number, number>>((m, s) => {
      const n = (s.unique_id ?? '').trim().length;
      m[n] = (m[n] ?? 0) + 1;
      return m;
    }, {}),
  )} (characters: shops) |`,
  `| Code length of current shops | ${JSON.stringify(
    current.reduce<Record<number, number>>((m, s) => {
      const n = (s.unique_name ?? '').trim().length;
      m[n] = (m[n] ?? 0) + 1;
      return m;
    }, {}),
  )} (characters: shops) |`,
  `| Digit draws with tickets | ${usedDigit.size} (with a result: ${[...usedDigit].filter((id) => digitResults.get(id)).length}) |`,
  `| Kubera draws with tickets | ${usedKubera.size} (with a result: ${[...usedKubera].filter((id) => kuberaResults.has(id)).length}) |`,
  `| Digit ticket lines | ${digitLines.length} — sales ₹${money(sumOf(digitLines, 'amount'))}, winnings ₹${money(sumOf(digitLines, 'winning_amount'))} |`,
  `| Kubera ticket lines | ${kuberaLines.length} — sales ₹${money(sumOf(kuberaLines, 'amount'))}, winnings ₹${money(sumOf(kuberaLines, 'winning_amount'))} |`,
  '',
  '## Per shop',
  '',
  '| Old id | Code | Kept as | Lines | Sales (₹) | Winnings (₹) |',
  '| --- | --- | --- | --- | --- | --- |',
  ...shops
    .map((s) => ({ s, f: byShop.get(s.legacyId) ?? { lines: 0, sales: 0, winnings: 0 } }))
    .sort((a, b) => b.f.sales - a.f.sales)
    .map(
      ({ s, f }) =>
        `| ${s.legacyId} | ${s.code} | ${s.source === 'shops' ? (s.status ? 'active' : 'inactive') : s.source === 'shops_backup' ? 'inactive (removed)' : 'inactive placeholder'} | ${f.lines} | ${money(f.sales)} | ${money(f.winnings)} |`,
    ),
  '',
  '## Problems',
  '',
  ...(problems.length ? problems.map((p) => `- ${p}`) : ['None.']),
  '',
  '## Flagged for checking (S0-c)',
  '',
  ...(flagged.length
    ? flagged.map(
        (id) => `- Old shop ${id}: winnings more than 10× sales; imported as recorded, marked in its status reason`,
      )
    : ['None.']),
  '',
  '## Region prices that differ from the old admin table (D10)',
  '',
  'Written as region price overrides with `--apply`, except rows held for confirmation (5× the admin price or more).',
  '',
  '| Region (old id) | Lottery | Game | Admin price | Region price |',
  '| --- | --- | --- | --- | --- |',
  ...(priceDiffs.length ? priceDiffs : ['| — | — | — | — | — |']),
  '',
  `Held for confirmation: ${
    regionPrices
      .filter((p) => p.held)
      .map((p) => `region ${p.regionLegacyId} lottery ${p.subCategoryId} ${p.typeName} ₹${p.regionPrice}`)
      .join('; ') || 'none'
  }.`,
  '',
];

// ---------------------------------------------------------------------------
// Writing (only with --apply)
// ---------------------------------------------------------------------------

if (apply) {
  const { db } = await import('../src/db/knex.js');
  const { currentDateTime } = await import('../src/common/time.js');
  const now = currentDateTime();
  try {
    const regionId = new Map<number, number>();
    const areaId = new Map<string, number>();
    const shopId = new Map<number, number>();
    const linked: number[] = [];

    // rollback record: what existed before this run
    const maxId = async (table: string) => Number((await db(table).max({ m: 'id' }).first())?.m ?? 0);
    const before = {
      api_shop_regions: await maxId('api_shop_regions'),
      api_shop_areas: await maxId('api_shop_areas'),
      api_shops: await maxId('api_shops'),
      api_shop_price_overrides: await maxId('api_shop_price_overrides'),
    };

    await db.transaction(async (trx) => {
      const upsertRegion = async (legacyId: number, name: string, status: number) => {
        const existing = await trx('api_shop_regions').where('legacy_id', legacyId).first();
        if (existing) return Number(existing.id);
        const byName = await trx('api_shop_regions').where('name', name).whereNull('legacy_id').first();
        if (byName) {
          await trx('api_shop_regions').where('id', byName.id).update({ legacy_id: legacyId });
          linked.push(-Number(byName.id)); // negative: a region
          return Number(byName.id);
        }
        const [id] = await trx('api_shop_regions').insert({ legacy_id: legacyId, name, status, created_at: now });
        return Number(id);
      };
      for (const r of regions) regionId.set(r.legacyId, await upsertRegion(r.legacyId, r.name, 1));
      regionId.set(NO_REGION, await upsertRegion(0, 'No region (old system)', 0));

      const areaFor = async (regionLegacyId: number, areaLegacyId: number) => {
        const region = regionId.get(regionLegacyId) ?? regionId.get(NO_REGION)!;
        const area = areas.find((a) => a.legacyId === areaLegacyId && a.regionLegacyId === regionLegacyId);
        const key = area ? `a${area.legacyId}` : `r${region}`;
        if (areaId.has(key)) return areaId.get(key)!;
        let id: number;
        if (area) {
          const existing = await trx('api_shop_areas').where('legacy_id', area.legacyId).first();
          id = existing
            ? Number(existing.id)
            : Number(
                (
                  await trx('api_shop_areas').insert({
                    legacy_id: area.legacyId,
                    region_id: region,
                    name: area.name,
                    status: 1,
                    created_at: now,
                  })
                )[0],
              );
        } else {
          const name = 'No area (old system)';
          const existing = await trx('api_shop_areas').where({ region_id: region, name }).first();
          id = existing
            ? Number(existing.id)
            : Number((await trx('api_shop_areas').insert({ region_id: region, name, status: 0, created_at: now }))[0]);
        }
        areaId.set(key, id);
        return id;
      };
      for (const a of areas) await areaFor(a.regionLegacyId, a.legacyId);

      for (const s of shops) {
        const existing = await trx('api_shops').where('legacy_id', s.legacyId).first();
        if (existing) {
          shopId.set(s.legacyId, Number(existing.id));
          continue;
        }
        const region = regionId.get(s.regionLegacyId) ?? regionId.get(NO_REGION)!;
        const area = await areaFor(regionId.has(s.regionLegacyId) ? s.regionLegacyId : NO_REGION, s.areaLegacyId);
        const sameMobile = await trx('api_shops').where('mobile', s.mobile).whereNull('legacy_id').first();
        if (sameMobile) {
          // registered on the new system already: link it, keep its own settings
          await trx('api_shops').where('id', sameMobile.id).update({ legacy_id: s.legacyId });
          shopId.set(s.legacyId, Number(sameMobile.id));
          linked.push(Number(sameMobile.id));
          continue;
        }
        const [id] = await trx('api_shops').insert({
          legacy_id: s.legacyId,
          shop_name: s.name.slice(0, 50),
          mobile: s.mobile,
          unique_name: s.code,
          device_id: s.deviceId || `imported-${s.legacyId}`,
          region_id: region,
          area_id: area,
          status: s.status,
          status_reason: s.reason,
          created_at: now,
        });
        shopId.set(s.legacyId, Number(id));
      }
    });

    // D10: region price overrides on the live admin tiers; existing overrides are kept
    for (const p of regionPrices) {
      const label = `region ${p.regionLegacyId} lottery ${p.subCategoryId} ${p.typeName} ₹${p.regionPrice}`;
      if (p.held) {
        overrideOutcome.push(`- Held for confirmation: ${label} (admin ₹${p.adminPrice})`);
        continue;
      }
      const scopeId = regionId.get(p.regionLegacyId);
      let priceId = 0;
      if (p.typeId !== null) {
        const tier = await db(`${p.game === '3D' ? '3d' : '4d'}_price_selections as p`)
          .join('3d_lottery as l', 'l.id', 'p.lottery_id')
          .where('l.category', String(p.subCategoryId))
          .where('l.agent_id', 0)
          .where('p.type_id', p.typeId)
          .first('p.id');
        if (!tier) {
          overrideOutcome.push(`- Not written: ${label} — this database has no admin tier of that type`);
          continue;
        }
        priceId = Number(tier.id);
      }
      if (!scopeId) {
        overrideOutcome.push(`- Not written: ${label} — region not imported`);
        continue;
      }
      const [inserted] = await db('api_shop_price_overrides')
        .insert({
          scope_type: 'region',
          scope_id: scopeId,
          sub_category_id: p.subCategoryId,
          game_type: p.game,
          price_id: priceId,
          ticket_price: p.regionPrice.toFixed(2),
          created_at: now,
          updated_at: now,
        })
        .onConflict(['scope_type', 'scope_id', 'sub_category_id', 'game_type', 'price_id'])
        .ignore();
      overrideOutcome.push(
        `- ${inserted ? 'Written' : 'Already present, kept'}: ${label} (region id ${scopeId}, tier id ${priceId})`,
      );
    }
    report.push('## Region price overrides written (D10)', '', ...overrideOutcome, '');
    report.push(
      '## Rollback record',
      '',
      `Highest ids before this run: ${JSON.stringify(before)}. Rows above these ids were added by the import; ` +
        `existing rows linked to an old id (negative = region): ${JSON.stringify(linked)} — set their legacy_id back to NULL. ` +
        'The history tables are removed with the migration 20261203_000007 rollback.',
      '',
    );

    // history draws and lines, in chunks (one transaction per chunk; re-runs skip existing rows)
    const drawId = { digits: new Map<number, number>(), kubera: new Map<number, number>() };
    const customerKey = async (kind: 'digits' | 'kubera') => {
      const list = (await db(kind === 'digits' ? 'lotterygames' : 'kubera_lotterygames').select(
        'id',
        'sub_category',
        'draw_date',
        'draw_time',
      )) as { id: number; sub_category: string; draw_date: string; draw_time: string }[];
      return new Map(list.map((d) => [`${String(d.sub_category).trim()}|${d.draw_date}|${d.draw_time}`, d.id]));
    };
    for (const kind of ['digits', 'kubera'] as const) {
      const match = await customerKey(kind);
      const draws = kind === 'digits' ? digitDraws : kuberaDraws;
      const used = kind === 'digits' ? usedDigit : usedKubera;
      const results = kind === 'digits' ? digitResults : kuberaResults;
      const list = [...used].filter((id) => draws.has(id)).map((id) => draws.get(id)!);
      for (let i = 0; i < list.length; i += 500) {
        await db('api_shop_history_draws')
          .insert(
            list.slice(i, i + 500).map((d) => ({
              kind,
              legacy_id: num(d.id),
              sub_category_id: num(d.sub_category),
              draw_date: validDate(d.draw_date) ?? '1970-01-01',
              start_time: d.start_time,
              end_time: d.end_time,
              draw_time: d.draw_time,
              result_value: results.get(num(d.id)) || null,
              customer_draw_id: match.get(`${num(d.sub_category)}|${d.draw_date}|${d.draw_time}`) ?? null,
            })),
          )
          .onConflict(['kind', 'legacy_id'])
          .ignore();
      }
      const stored = (await db('api_shop_history_draws').where('kind', kind).select('id', 'legacy_id')) as {
        id: number;
        legacy_id: number;
      }[];
      for (const d of stored) drawId[kind].set(d.legacy_id, d.id);
    }
    for (const kind of ['digits', 'kubera'] as const) {
      const lines = kind === 'digits' ? digitLines : kuberaLines;
      const mapped = lines
        .map((l) => ({
          kind,
          legacy_id: num(l.id),
          shop_id: shopId.get(num(l.user_id)),
          history_draw_id: drawId[kind].get(num(kind === 'digits' ? l.ticket_id : l.game_id)),
          bill_no: (l.bill_no ?? '').trim().slice(0, 32) || null,
          game_type: kind === 'digits' ? (l.game_type ?? '').trim() : 'kubera',
          position: (l.selected_position ?? '').trim().slice(0, 4),
          number: (l.number ?? '').trim().slice(0, 10),
          count: num(l.count),
          amount: num(l.amount).toFixed(2),
          winning_amount: num(l.winning_amount).toFixed(2),
          legacy_price_id: kind === 'digits' ? num(l['3d_id']) || num(l['4d_id']) || null : null,
          created_at: validDate(l.created_at),
        }))
        .filter((l) => l.shop_id && l.history_draw_id);
      for (let i = 0; i < mapped.length; i += 1000) {
        await db('api_shop_history_lines')
          .insert(mapped.slice(i, i + 1000))
          .onConflict(['kind', 'legacy_id'])
          .ignore();
      }
      report.push(`Applied: ${mapped.length} of ${lines.length} ${kind} lines written or already present.`);
    }
  } finally {
    await db.destroy();
  }
}

writeFileSync(path.join(root, 'docs', 'SHOP_IMPORT_REPORT.md'), report.join('\n'));
console.log(
  JSON.stringify({
    mode: apply ? 'applied' : 'dry run',
    shops: shops.length,
    regions: regions.length,
    areas: areas.length,
    digitLines: digitLines.length,
    kuberaLines: kuberaLines.length,
    problems: problems.length,
    regionPriceDifferences: priceDiffs.length,
  }),
);
