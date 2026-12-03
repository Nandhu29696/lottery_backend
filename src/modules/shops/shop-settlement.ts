import type { Knex } from 'knex';
import { money, sum, type Money } from '../../common/money.js';
import type {
  DigitsPrizeselectionRow,
  KuberaPrizeselectionRow,
  PriceSelections3dRow,
  PriceSelections4dRow,
} from '../../db/schema.generated.js';
import { planDigitSettlement, planKuberaSettlement } from '../results/settlement-engine.js';

/**
 * Plan P4 / S3: shop tickets are paid from the same result as customer tickets, in the
 * same transaction as the declaration, with the same rules (settlement-engine.ts) and the
 * admin prizes. Shops have no wallet: the winnings are written on each ticket line and the
 * shop pays the player at the counter; the shop's balance is sales − winnings.
 *
 * PHP (shop platform) zero-padded the winning number to 4 digits first; declared numbers
 * here always have 4 digits, and the padding is kept for safety.
 *
 * A correction resets the draw's shop lines and pays them again; deleting a result resets
 * them. Nothing else needs reversing, because no balance is credited.
 */

export interface ShopSettlementSummary {
  shopWinnings: string;
  shopWinningLines: number;
}

const TABLE = { digits: 'api_shop_digit_lines', kubera: 'api_shop_kubera_lines' } as const;

export async function resetShopLines(trx: Knex.Transaction, kind: 'digits' | 'kubera', drawId: number) {
  await trx(TABLE[kind]).where('draw_id', drawId).update({ winning_amount: 0 });
}

async function writeWinnings(trx: Knex.Transaction, table: string, winnings: Map<number, Money>) {
  const entries = [...winnings.entries()];
  for (let i = 0; i < entries.length; i += 500) {
    const chunk = entries.slice(i, i + 500);
    await trx(table)
      .whereIn(
        'id',
        chunk.map(([id]) => id),
      )
      .update({
        winning_amount: trx.raw(
          `CASE id ${chunk.map(() => 'WHEN ? THEN ?').join(' ')} ELSE winning_amount END`,
          chunk.flatMap(([id, amount]) => [id, amount.toFixed(2)]),
        ),
      });
  }
}

const summary = (winnings: Map<number, Money>): ShopSettlementSummary => ({
  shopWinnings: sum(winnings.values()).toFixed(2),
  shopWinningLines: winnings.size,
});

/** Parses the settlement value of a Kubera result ("A=1,B=2,…,J=0"). */
export function parseKuberaValue(value: string): Record<string, string> {
  return Object.fromEntries(
    value
      .split(',')
      .map((pair) => pair.split('='))
      .filter((p) => p.length === 2)
      .map(([k, v]) => [k!.trim(), v!.trim()]),
  );
}

/** What the shop tickets of a draw win with this result, per line (reads only: used by the pre-check too). */
export async function planShopLines(
  trx: Knex | Knex.Transaction,
  kind: 'digits' | 'kubera',
  drawId: number,
  resultValue: string,
): Promise<Map<number, Money>> {
  if (kind === 'kubera') {
    const lines = await trx('api_shop_kubera_lines')
      .where('draw_id', drawId)
      .select('id', 'shop_id', 'position', 'number', 'count');
    if (!lines.length) return new Map();
    const draw = await trx('kubera_lotterygames').where('id', drawId).first();
    const prize = await trx('kubera_tickets')
      .where({ category: String(draw?.sub_category), agent_id: 0 })
      .orderBy('id')
      .first();
    const plan = planKuberaSettlement({
      numbers: parseKuberaValue(resultValue),
      lines: lines.map(
        (l: { id: number; shop_id: number; position: string; number: string; count: number }) =>
          ({
            id: l.id,
            user_id: l.shop_id,
            selected_position: l.position,
            number: l.number,
            count: l.count,
          }) as unknown as KuberaPrizeselectionRow,
      ),
      winAmount: prize?.win_amount,
      userAgents: new Map(),
      agentWinCommission: new Map(),
    });
    return plan.lineWinnings;
  }

  const lines = await trx('api_shop_digit_lines')
    .where('draw_id', drawId)
    .select('id', 'shop_id', 'game_type', 'position', 'number', 'count', 'price_id_3d', 'price_id_4d');
  if (!lines.length) return new Map();
  const draw = await trx('lotterygames').where('id', drawId).first();
  const admin = await trx('3d_lottery')
    .where({ category: String(draw?.sub_category), agent_id: 0 })
    .orderBy('id')
    .first();
  type Line = {
    id: number;
    shop_id: number;
    game_type: string;
    position: string;
    number: string;
    count: number;
    price_id_3d: number | null;
    price_id_4d: number | null;
  };
  const ids3d = [...new Set((lines as Line[]).map((l) => l.price_id_3d).filter((v): v is number => v !== null))];
  const ids4d = [...new Set((lines as Line[]).map((l) => l.price_id_4d).filter((v): v is number => v !== null))];
  const [rows3d, rows4d] = await Promise.all([
    ids3d.length ? trx<PriceSelections3dRow>('3d_price_selections').whereIn('id', ids3d) : [],
    ids4d.length ? trx<PriceSelections4dRow>('4d_price_selections').whereIn('id', ids4d) : [],
  ]);
  const plan = planDigitSettlement({
    winningNumber: resultValue.padStart(4, '0'),
    lines: (lines as Line[]).map(
      (l) =>
        ({
          id: l.id,
          user_id: l.shop_id,
          game_type: l.game_type,
          selected_position: l.position,
          number: l.number,
          count: l.count,
          '3d_id': l.price_id_3d,
          '4d_id': l.price_id_4d,
        }) as unknown as DigitsPrizeselectionRow,
    ),
    amount1D: admin?.['1D_amount'],
    amount2D: admin?.['2D_amount'],
    prices3d: new Map(rows3d.map((r) => [r.id, r])),
    prices4d: new Map(rows4d.map((r) => [r.id, r])),
    userAgents: new Map(),
    agentRules: new Map(),
    payWinCommission1D2D: false,
  });
  return plan.lineWinnings;
}

export async function settleShopLines(
  trx: Knex.Transaction,
  kind: 'digits' | 'kubera',
  drawId: number,
  resultValue: string,
): Promise<ShopSettlementSummary> {
  await resetShopLines(trx, kind, drawId);
  const winnings = await planShopLines(trx, kind, drawId, resultValue);
  await writeWinnings(trx, TABLE[kind], winnings);
  return summary(winnings);
}

/** Preview of what shops would pay their winners (pre-check). */
export async function previewShopLines(kind: 'digits' | 'kubera', drawId: number, resultValue: string, exec: Knex) {
  const winnings = await planShopLines(exec, kind, drawId, resultValue);
  const largest = [...winnings.values()].reduce((m, v) => (v.greaterThan(m) ? v : m), money(0));
  return { ...summary(winnings), largestShopLine: largest.toFixed(2) };
}
