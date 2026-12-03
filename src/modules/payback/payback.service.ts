import { AppError } from '../../common/errors.js';
import { legacyMoney, type Money } from '../../common/money.js';
import { env } from '../../config/env.js';
import { db } from '../../db/knex.js';
import { currentDateTime } from '../../common/time.js';
import { auditRepository } from '../../db/repositories/system.repository.js';
import { withTransaction } from '../../db/transaction.js';
import type { Principal } from '../auth/tokens.service.js';
import type { PriceTableInput, Tier3dInput, Tier4dInput } from '../admin/catalogue-admin.service.js';
import type { Knex } from 'knex';
import {
  minimumPrice,
  paybackPercent,
  paybackStatus,
  parseTargets,
  suggestedPrizes,
  type PaybackGame,
  type PaybackStatus,
} from './payback.js';

/**
 * Plan P2 (CUSTOMER_AGENT_SHOP_PLAN.md §5.2): the payback target in the prize
 * tables (R1), the review of every table (R2) and the actual payback of settled
 * draws with profit after agent commission (R4).
 */

// ---------------------------------------------------------------------------
// Approvals plan §5 (decision D12): the payback setting, 70/30 or 60/40, chosen in the
// panel. It is the share of sales the prize tables are designed to pay back; the rest is
// margin. It never touches results. Kept in api_settings; every process re-reads it at
// most PAYBACK_SETTING_TTL_MS after a change (the process that changes it at once).
// ---------------------------------------------------------------------------

export const PAYBACK_SETTING_KEY = 'payback.target_percent';
export const PAYBACK_OPTIONS = [70, 60] as const;
const PAYBACK_SETTING_TTL_MS = 30_000;
let stored: { percent: number | null; at: number } | null = null;

/** Loads the panel setting when it is older than the TTL (call before reading targets). */
export async function ensurePaybackSetting(force = false): Promise<void> {
  if (!force && stored && Date.now() - stored.at < PAYBACK_SETTING_TTL_MS) return;
  const row = await db('api_settings').where('key', PAYBACK_SETTING_KEY).first();
  const percent = row ? Number(row.value) : null;
  stored = { percent: percent !== null && Number.isFinite(percent) ? percent : null, at: Date.now() };
}

/** The general target: the panel setting, else PAYBACK_TARGET_PERCENT from .env. */
export function defaultPaybackTarget(): number {
  return stored?.percent ?? env.PAYBACK_TARGET_PERCENT;
}

/** Target per game. A panel setting applies to every game; without one, .env per-game overrides apply. */
export function paybackTargets(): Record<PaybackGame, number> {
  if (stored?.percent) return parseTargets(stored.percent, []);
  return parseTargets(env.PAYBACK_TARGET_PERCENT, env.PAYBACK_TARGET_BY_GAME);
}

export async function paybackSetting() {
  await ensurePaybackSetting();
  const row = await db('api_settings').where('key', PAYBACK_SETTING_KEY).first();
  return {
    targetPercent: defaultPaybackTarget(),
    split: `${defaultPaybackTarget()}/${100 - defaultPaybackTarget()}`,
    options: PAYBACK_OPTIONS.map((p) => ({ targetPercent: p, split: `${p}/${100 - p}` })),
    source: row ? 'panel' : 'env',
    updatedAt: row?.updated_at ?? null,
    updatedBy: row ? { type: row.updated_by_type, id: row.updated_by_id } : null,
  };
}

/** Sets 70 or 60, or null to go back to the .env value. */
export async function setPaybackSetting(actor: Principal, targetPercent: number | null) {
  await withTransaction(async (trx) => {
    const before = await trx('api_settings').where('key', PAYBACK_SETTING_KEY).forUpdate().first();
    if (targetPercent === null) {
      await trx('api_settings').where('key', PAYBACK_SETTING_KEY).delete();
    } else if (before) {
      await trx('api_settings')
        .where('key', PAYBACK_SETTING_KEY)
        .update({
          value: String(targetPercent),
          updated_by_type: actor.type,
          updated_by_id: String(actor.id),
          updated_at: currentDateTime(),
        });
    } else {
      await trx('api_settings').insert({
        key: PAYBACK_SETTING_KEY,
        value: String(targetPercent),
        updated_by_type: actor.type,
        updated_by_id: String(actor.id),
        updated_at: currentDateTime(),
      });
    }
    await auditRepository.record(
      {
        actorType: actor.type,
        actorId: actor.id,
        action: 'payback.setting',
        entityType: 'api_settings',
        entityId: PAYBACK_SETTING_KEY,
        before: { targetPercent: before ? Number(before.value) : null },
        after: { targetPercent },
      },
      trx,
    );
  });
  await ensurePaybackSetting(true);
  return paybackSetting();
}

export interface GameCheck {
  /** form path of the field to change: the first prize ("win1d", "tiers3d.1.winAbc") or the price */
  path: string;
  game: PaybackGame;
  label: string;
  price: string;
  prizes: string[];
  /**
   * 'own': the table's own prizes are paid. 'admin': an agent's 1D, 2D and Kubera
   * tickets are paid the ADMIN prizes (settlement, as in PHP) — only the price is the agent's.
   */
  prizeSource: 'own' | 'admin';
  payback: number | null;
  target: number;
  status: PaybackStatus | null;
  /** prizes for the target (own prizes), when above it */
  suggestedPrizes: string[] | null;
  /** lowest whole-rupee price for the target (admin prizes), when above it */
  suggestedPrice: string | null;
}

function check(
  game: PaybackGame,
  label: string,
  path: string,
  price: unknown,
  prizes: unknown[],
  targets: Record<PaybackGame, number>,
  prizeSource: 'own' | 'admin' = 'own',
): GameCheck {
  const target = targets[game];
  const payback = paybackPercent(game, price, prizes);
  const above = payback !== null && payback > target;
  return {
    path,
    game,
    label,
    price: String(price ?? ''),
    prizes: prizes.map((p) => String(p ?? '')),
    prizeSource,
    payback,
    target,
    status: paybackStatus(payback, target),
    suggestedPrizes: above && prizeSource === 'own' ? suggestedPrizes(game, price, prizes, target) : null,
    suggestedPrice: above && prizeSource === 'admin' ? minimumPrice(game, prizes, target) : null,
  };
}

/** Admin prizes an agent's customers are paid for 1D and 2D of a lottery. */
export interface AdminDigitPrizes {
  win1d: string;
  win2d: string;
}

/**
 * Payback of every game of a digit price table (1D, 2D and each 3D / 4D tier).
 * `adminPrizes` (agent tables): 1D and 2D pay the admin prizes, so their payback is
 * the admin prize against the agent's price, and the field to change is the price.
 */
export function checkPriceTable(
  input: Omit<PriceTableInput, 'tiers3d' | 'tiers4d'> & {
    tiers3d: (Tier3dInput & { typeName?: string | null })[];
    tiers4d: (Tier4dInput & { typeName?: string | null })[];
  },
  targets = paybackTargets(),
  adminPrizes?: AdminDigitPrizes | null,
): GameCheck[] {
  const tierLabel = (game: string, name: string | null | undefined, i: number) =>
    `${game} ${(name ?? '').trim() || `tier ${i + 1}`}`;
  const oneTwo = adminPrizes
    ? [
        check('1D', '1D', 'price1d', input.price1d, [adminPrizes.win1d], targets, 'admin'),
        check('2D', '2D', 'price2d', input.price2d, [adminPrizes.win2d], targets, 'admin'),
      ]
    : [
        check('1D', '1D', 'win1d', input.price1d, [input.win1d], targets),
        check('2D', '2D', 'win2d', input.price2d, [input.win2d], targets),
      ];
  return [
    ...oneTwo,
    ...input.tiers3d.map((t, i) =>
      check(
        '3D',
        tierLabel('3D', t.typeName, i),
        `tiers3d.${i}.winAbc`,
        t.ticketPrice,
        [t.winAbc, t.winBc, t.winC],
        targets,
      ),
    ),
    ...input.tiers4d.map((t, i) =>
      check(
        '4D',
        tierLabel('4D', t.typeName, i),
        `tiers4d.${i}.winAbcd`,
        t.ticketPrice,
        [t.winAbcd, t.winBcd, t.winCd, t.winD],
        targets,
      ),
    ),
  ];
}

/** Kubera price; `adminWin` for an agent row (its customers are paid the admin prize). */
export function checkKuberaPrice(
  price: unknown,
  winAmount: unknown,
  targets = paybackTargets(),
  adminWin?: unknown,
): GameCheck {
  return adminWin !== undefined && adminWin !== null
    ? check('KUBERA', 'Kubera', 'price', price, [adminWin], targets, 'admin')
    : check('KUBERA', 'Kubera', 'winAmount', price, [winAmount], targets);
}

/** Admin 1D / 2D prizes of a lottery (the first admin table, as settlement reads it). */
export async function adminDigitPrizes(subCategoryId: number, trx: Knex | Knex.Transaction = db) {
  const table = await trx('3d_lottery')
    .where({ category: String(subCategoryId), agent_id: 0 })
    .orderBy('id')
    .first();
  return table ? { win1d: String(table['1D_amount'] ?? ''), win2d: String(table['2D_amount'] ?? '') } : null;
}

/** Admin Kubera prize of a lottery (the first admin row, as settlement reads it). */
export async function adminKuberaWin(subCategoryId: number, trx: Knex | Knex.Transaction = db) {
  const row = await trx('kubera_tickets')
    .where({ category: String(subCategoryId), agent_id: 0 })
    .orderBy('id')
    .first();
  return row ? String(row.win_amount) : null;
}

/**
 * Agents may not save a table that pays back more than the target (decision D3).
 * Refuses with one field error per game over the target, naming the payback and the
 * prizes — or, for games paid at admin prizes, the lowest price — that fit.
 */
export function assertWithinTarget(checks: GameCheck[]): void {
  const above = checks.filter((c) => c.status === 'above');
  if (!above.length) return;
  const fix = (c: GameCheck) =>
    c.suggestedPrice
      ? `. Your customers are paid the admin prize (₹${c.prizes[0]}); lowest ticket price for the limit: ₹${c.suggestedPrice}`
      : c.suggestedPrizes
        ? `. Prizes for the limit: ${c.suggestedPrizes.join(' / ')}`
        : '';
  throw new AppError(
    422,
    'PAYBACK_ABOVE_TARGET',
    `Tickets would pay back more than the allowed share of sales: ${above
      .map((c) => `${c.label} ${c.payback}% (limit ${c.target}%)`)
      .join(', ')}`,
    above.map((c) => ({
      path: c.path,
      message: `${c.label} pays back ${c.payback}% of sales; the limit is ${c.target}%${fix(c)}`,
      payback: c.payback,
      target: c.target,
      suggestedPrizes: c.suggestedPrizes,
      suggestedPrice: c.suggestedPrice,
    })),
  );
}

// ---------------------------------------------------------------------------
// R2: review of every prize table (admin defaults and every agent)
// ---------------------------------------------------------------------------

interface TableRow {
  owner: { agentId: number; name: string };
  kind: 'digits' | 'kubera';
  tableId: number;
  subCategoryId: number;
  lottery: string | null;
  games: GameCheck[];
}

export async function reviewTables() {
  await ensurePaybackSetting();
  const targets = paybackTargets();
  const [tables, tiers3d, tiers4d, kubera, agents, categories] = await Promise.all([
    db('3d_lottery').select('*').orderBy('agent_id').orderBy('category'),
    db('3d_price_selections').select('*').orderBy('id'),
    db('4d_price_selections').select('*').orderBy('id'),
    db('kubera_tickets').select('*').orderBy('agent_id').orderBy('category'),
    db('agents').select('id', 'name'),
    db('ticket_category').select('id', 'sub_category'),
  ]);
  const agentName = new Map(agents.map((a: { id: number; name: string }) => [Number(a.id), a.name]));
  const lottery = new Map(
    categories.map((c: { id: number; sub_category: string }) => [Number(c.id), c.sub_category.trim()]),
  );
  const owner = (agentId: number) => ({
    agentId,
    name: agentId === 0 ? 'Admin defaults' : (agentName.get(agentId) ?? `Agent ${agentId} (deleted)`),
  });

  // what an agent's customers are actually paid for 1D, 2D and Kubera: the first admin row of the lottery
  const adminDigits = new Map<number, AdminDigitPrizes>();
  for (const t of [...(tables as Record<string, unknown>[])].sort((a, b) => Number(a.id) - Number(b.id))) {
    const sub = Number(t.category);
    if (Number(t.agent_id) === 0 && !adminDigits.has(sub)) {
      adminDigits.set(sub, { win1d: String(t['1D_amount'] ?? ''), win2d: String(t['2D_amount'] ?? '') });
    }
  }
  const adminKubera = new Map<number, string>();
  for (const k of [...(kubera as Record<string, unknown>[])].sort((a, b) => Number(a.id) - Number(b.id))) {
    const sub = Number(k.category);
    if (Number(k.agent_id) === 0 && !adminKubera.has(sub)) adminKubera.set(sub, String(k.win_amount));
  }

  const rows: TableRow[] = [];
  for (const t of tables as Record<string, unknown>[]) {
    const id = Number(t.id);
    const subCategoryId = Number(t.category);
    const mine3 = (tiers3d as Record<string, unknown>[]).filter((r) => String(r.lottery_id) === String(id));
    const mine4 = (tiers4d as Record<string, unknown>[]).filter((r) => Number(r.lottery_id) === id);
    rows.push({
      owner: owner(Number(t.agent_id)),
      kind: 'digits',
      tableId: id,
      subCategoryId,
      lottery: lottery.get(subCategoryId) ?? null,
      games: checkPriceTable(
        {
          price1d: String(t['1D_price'] ?? ''),
          win1d: String(t['1D_amount'] ?? ''),
          price2d: String(t['2D_price'] ?? ''),
          win2d: String(t['2D_amount'] ?? ''),
          tiers3d: mine3.map((r) => ({
            typeId: Number(r.type_id),
            typeName: String(r.type_name ?? ''),
            ticketPrice: String(r.ticket_price ?? ''),
            winAbc: String(r.win_amount_abc ?? ''),
            winBc: String(r.win_amount_bc ?? ''),
            winC: String(r.win_amount_c ?? ''),
          })),
          tiers4d: mine4.map((r) => ({
            typeId: Number(r.type_id),
            typeName: String(r.type_name ?? ''),
            ticketPrice: String(r.ticket_price ?? ''),
            winAbcd: String(r.win_amount_abcd ?? ''),
            winBcd: String(r.win_amount_bcd ?? ''),
            winCd: String(r.win_amount_cd ?? ''),
            winD: String(r.win_amount_d ?? ''),
          })),
        },
        targets,
        Number(t.agent_id) > 0 ? (adminDigits.get(subCategoryId) ?? null) : null,
      ),
    });
  }
  for (const k of kubera as Record<string, unknown>[]) {
    const subCategoryId = Number(k.category);
    rows.push({
      owner: owner(Number(k.agent_id)),
      kind: 'kubera',
      tableId: Number(k.id),
      subCategoryId,
      lottery: lottery.get(subCategoryId) ?? null,
      games: [
        checkKuberaPrice(
          k.price_amount,
          k.win_amount,
          targets,
          Number(k.agent_id) > 0 ? (adminKubera.get(subCategoryId) ?? null) : undefined,
        ),
      ],
    });
  }
  const games = rows.flatMap((r) => r.games).filter((g) => g.payback !== null);
  return {
    targets,
    rows,
    summary: {
      tables: rows.length,
      games: games.length,
      above: games.filter((g) => g.status === 'above').length,
      onTarget: games.filter((g) => g.status === 'on_target').length,
      below: games.filter((g) => g.status === 'below').length,
    },
  };
}

// ---------------------------------------------------------------------------
// R4: actual payback of declared draws, profit after agent commission
// ---------------------------------------------------------------------------

export type PaybackGroup = 'day' | 'game' | 'lottery' | 'agent';

interface Figures {
  sales: Money;
  winnings: Money;
  commission: Money;
  tickets: number;
}

const zero = (): Figures => ({
  sales: legacyMoney(0),
  winnings: legacyMoney(0),
  commission: legacyMoney(0),
  tickets: 0,
});

/**
 * What customers paid for a ticket line: digit lines store the UNIT price in `amount`
 * (as PHP does) and Kubera lines the line total — so digit sales are amount × count.
 */
const LINE_SALES = { digits: 'd.amount * d.count', kubera: 'd.amount' } as const;

const DRAW_SOURCES = {
  digits: {
    lines: 'digits_prizeselection',
    drawKey: 'd.ticket_id',
    draws: 'lotterygames',
    results: 'draw_results',
    category: 1,
  },
  kubera: {
    lines: 'kubera_prizeselection',
    drawKey: 'd.game_id',
    draws: 'kubera_lotterygames',
    results: 'kubera_draw_results',
    category: 3,
  },
} as const;

function keyExpression(kind: 'digits' | 'kubera', group: PaybackGroup, table: 'd' | 'ace') {
  switch (group) {
    case 'day':
      return 'l.draw_date';
    case 'lottery':
      return 'l.sub_category';
    case 'agent':
      return table === 'd'
        ? 'CASE WHEN s.agent_id IS NULL OR s.agent_id = 0 THEN 0 ELSE s.agent_id END'
        : 'ace.agent_id';
    case 'game':
      return kind === 'kubera' ? "'KUBERA'" : `${table}.game_type`;
  }
}

/**
 * Sales, winnings, payback and profit (sales − winnings − agent commission) of the
 * draws dated in the period that have a result. Draws still waiting for a result are
 * counted separately (`pendingSales`), never mixed into the payback.
 */
export async function actualPayback(filter: { from: string; to: string; group: PaybackGroup }) {
  await ensurePaybackSetting();
  const groups = new Map<string, Figures>();
  const total = zero();
  let pendingSales = legacyMoney(0);
  const add = (key: string, part: Partial<Figures>) => {
    const g = groups.get(key) ?? zero();
    for (const target of [g, total]) {
      if (part.sales) target.sales = target.sales.plus(part.sales);
      if (part.winnings) target.winnings = target.winnings.plus(part.winnings);
      if (part.commission) target.commission = target.commission.plus(part.commission);
      if (part.tickets) target.tickets += part.tickets;
    }
    groups.set(key, g);
  };

  for (const kind of ['digits', 'kubera'] as const) {
    const src = DRAW_SOURCES[kind];
    const declared = db(`${src.results} as r`).select(db.raw('1')).whereRaw('r.game_name = CAST(l.id AS CHAR)');
    const key = keyExpression(kind, filter.group, 'd');
    const sales = (await db(`${src.lines} as d`)
      .join(`${src.draws} as l`, 'l.id', src.drawKey)
      .leftJoin('users as s', 's.id', 'd.user_id')
      .whereBetween('l.draw_date', [filter.from, filter.to])
      .whereExists(declared)
      .select(
        db.raw(`${key} AS k`),
        db.raw(`COALESCE(SUM(${LINE_SALES[kind]}), 0) AS sales`),
        db.raw('COALESCE(SUM(d.winning_amount), 0) AS winnings'),
        db.raw('COALESCE(SUM(d.count), 0) AS tickets'),
      )
      .groupByRaw(key)) as { k: unknown; sales: string; winnings: string; tickets: string | number }[];
    for (const r of sales) {
      add(String(r.k), {
        sales: legacyMoney(r.sales),
        winnings: legacyMoney(r.winnings),
        tickets: Number(r.tickets),
      });
    }

    const pending = (await db(`${src.lines} as d`)
      .join(`${src.draws} as l`, 'l.id', src.drawKey)
      .whereBetween('l.draw_date', [filter.from, filter.to])
      .whereNotExists(declared)
      .select(db.raw(`COALESCE(SUM(${LINE_SALES[kind]}), 0) AS total`))
      .first()) as { total?: string } | undefined;
    pendingSales = pendingSales.plus(legacyMoney(pending?.total));

    // plan P4 / X1: shop counter sales of the same declared draws (line totals; shops have no agent commission)
    const shopLines = kind === 'digits' ? 'api_shop_digit_lines' : 'api_shop_kubera_lines';
    const shopKey =
      filter.group === 'agent'
        ? "'shops'"
        : filter.group === 'game'
          ? kind === 'kubera'
            ? "'KUBERA'"
            : 'sl.game_type'
          : keyExpression(kind, filter.group, 'd');
    const shopSales = (await db(`${shopLines} as sl`)
      .join(`${src.draws} as l`, 'l.id', 'sl.draw_id')
      .whereBetween('l.draw_date', [filter.from, filter.to])
      .whereExists(declared)
      .select(
        db.raw(`${shopKey} AS k`),
        db.raw('COALESCE(SUM(sl.amount), 0) AS sales'),
        db.raw('COALESCE(SUM(sl.winning_amount), 0) AS winnings'),
        db.raw('COALESCE(SUM(sl.count), 0) AS tickets'),
      )
      .groupByRaw(shopKey)) as { k: unknown; sales: string; winnings: string; tickets: string | number }[];
    for (const r of shopSales) {
      add(String(r.k), { sales: legacyMoney(r.sales), winnings: legacyMoney(r.winnings), tickets: Number(r.tickets) });
    }
    const shopPending = (await db(`${shopLines} as sl`)
      .join(`${src.draws} as l`, 'l.id', 'sl.draw_id')
      .whereBetween('l.draw_date', [filter.from, filter.to])
      .whereNotExists(declared)
      .select(db.raw('COALESCE(SUM(sl.amount), 0) AS total'))
      .first()) as { total?: string } | undefined;
    pendingSales = pendingSales.plus(legacyMoney(shopPending?.total));

    // agent commission of the same declared draws (ticket commission + count × win commission)
    const aceKey = keyExpression(kind, filter.group, 'ace');
    const commission = (await db('agent_commission_earned as ace')
      .join(`${src.draws} as l`, 'l.id', 'ace.ticket_id')
      .where('ace.category', src.category)
      .whereBetween('l.draw_date', [filter.from, filter.to])
      .whereExists(declared)
      .select(
        db.raw(`${aceKey} AS k`),
        db.raw(
          'COALESCE(SUM(ace.ticket_commission), 0) + COALESCE(SUM(ace.count * ace.win_commission), 0) AS commission',
        ),
      )
      .groupByRaw(aceKey)) as { k: unknown; commission: string }[];
    for (const r of commission) add(String(r.k), { commission: legacyMoney(r.commission) });
  }

  const [agents, categories] = await Promise.all([
    filter.group === 'agent' ? db('agents').select('id', 'name') : Promise.resolve([]),
    filter.group === 'lottery' ? db('ticket_category').select('id', 'sub_category') : Promise.resolve([]),
  ]);
  const agentName = new Map((agents as { id: number; name: string }[]).map((a) => [String(a.id), a.name]));
  const lotteryName = new Map(
    (categories as { id: number; sub_category: string }[]).map((c) => [String(c.id), c.sub_category.trim()]),
  );
  const targets = paybackTargets();
  const label = (key: string) => {
    if (filter.group === 'agent')
      return key === '0'
        ? 'Direct customers (no agent)'
        : key === 'shops'
          ? 'Shops (counter sales)'
          : (agentName.get(key) ?? `Agent ${key}`);
    if (filter.group === 'lottery') return lotteryName.get(key) ?? `Lottery ${key}`;
    if (filter.group === 'game') return key === 'KUBERA' ? 'Kubera' : key || 'Unknown';
    return key;
  };
  const view = (f: Figures, target: number) => {
    const profit = f.sales.minus(f.winnings).minus(f.commission);
    const pct = (part: Money) => (f.sales.gt(0) ? Number(part.div(f.sales).times(100).toFixed(1)) : null);
    const payback = pct(f.winnings);
    return {
      tickets: f.tickets,
      sales: f.sales.toFixed(2),
      winnings: f.winnings.toFixed(2),
      commission: f.commission.toFixed(2),
      profit: profit.toFixed(2),
      paybackPercent: payback,
      commissionPercent: pct(f.commission),
      marginPercent: pct(profit),
      target,
      aboveTarget: payback !== null && payback > target,
    };
  };
  const targetOf = (key: string) =>
    filter.group === 'game' && (['1D', '2D', '3D', '4D', 'KUBERA'] as string[]).includes(key)
      ? targets[key as PaybackGame]
      : defaultPaybackTarget();

  const rows = [...groups.entries()]
    .filter(([, f]) => f.sales.gt(0) || f.winnings.gt(0) || f.commission.gt(0))
    .map(([key, f]) => ({ key, label: label(key), ...view(f, targetOf(key)) }))
    .sort((a, b) =>
      filter.group === 'day'
        ? a.key.localeCompare(b.key)
        : Number(b.sales) - Number(a.sales) || a.key.localeCompare(b.key),
    );
  return {
    from: filter.from,
    to: filter.to,
    group: filter.group,
    target: defaultPaybackTarget(),
    totals: view(total, defaultPaybackTarget()),
    pendingSales: pendingSales.toFixed(2),
    rows,
  };
}

/** Admin prizes per lottery (what an agent's customers are paid for 1D, 2D and Kubera). */
export async function adminPrizeMap() {
  const [tables, kubera] = await Promise.all([
    db('3d_lottery').where('agent_id', 0).orderBy('id').select('category', '1D_amount', '2D_amount'),
    db('kubera_tickets').where('agent_id', 0).orderBy('id').select('category', 'win_amount'),
  ]);
  const digits: Record<string, AdminDigitPrizes> = {};
  for (const t of tables as Record<string, unknown>[]) {
    const key = String(Number(t.category));
    digits[key] ??= { win1d: String(t['1D_amount'] ?? ''), win2d: String(t['2D_amount'] ?? '') };
  }
  const kuberaWins: Record<string, string> = {};
  for (const k of kubera as Record<string, unknown>[]) kuberaWins[String(Number(k.category))] ??= String(k.win_amount);
  return { digits, kubera: kuberaWins };
}
