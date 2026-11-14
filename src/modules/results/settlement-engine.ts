import { legacyMoney, money, type Money } from '../../common/money.js';
import type {
  AgentCommisionRow,
  DigitsPrizeselectionRow,
  KuberaPrizeselectionRow,
  PriceSelections3dRow,
  PriceSelections4dRow,
} from '../../db/schema.generated.js';

/**
 * Pure winner calculation — no database access, so every rule is unit-testable.
 * Mirrors PHP Lottery_games::process_3d_winner(), process_state_winner() and
 * process_kubera_winner() of the customer platform.
 */

/** PHP (int) cast of a legacy money string: "1500.75" -> 1500. */
export const phpInt = (value: unknown): Money => money(Math.trunc(legacyMoney(value).toNumber()));

/** PHP 7 loose `==` between strings: numeric strings compare as numbers ("05" == "5"). */
export function phpLooseEquals(a: string, b: string): boolean {
  const numeric = /^\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/;
  if (numeric.test(a) && numeric.test(b)) return Number(a) === Number(b);
  return a === b;
}

export interface UserCredit {
  userId: number;
  agentId: number;
  winnings: Money;
  /** Agent win commission, deducted from the user's winnings (PHP behaviour). */
  commission: Money;
}

export interface WinCommissionUpdate {
  agentId: number;
  userId: number;
  position: string;
  number: string;
  priceColumn?: '3d_id' | '4d_id';
  priceId?: number;
  /** Per-ticket rate written to agent_commission_earned.win_commission. */
  rate: Money;
}

export interface SettlementPlan {
  /** Winning amount per ticket line (only lines that won). */
  lineWinnings: Map<number, Money>;
  credits: Map<number, UserCredit>;
  winCommissionUpdates: WinCommissionUpdate[];
}

function credit(plan: SettlementPlan, userId: number, agentId: number): UserCredit {
  let entry = plan.credits.get(userId);
  if (!entry) {
    entry = { userId, agentId, winnings: money(0), commission: money(0) };
    plan.credits.set(userId, entry);
  }
  return entry;
}

const emptyPlan = (): SettlementPlan => ({ lineWinnings: new Map(), credits: new Map(), winCommissionUpdates: [] });

// ---------------------------------------------------------------------------
// Digits (1D / 2D / 3D / 4D)
// ---------------------------------------------------------------------------

export interface DigitSettlementInput {
  winningNumber: string;
  lines: DigitsPrizeselectionRow[];
  /** 1D_amount / 2D_amount of the ADMIN price table (PHP uses admin amounts for everyone). */
  amount1D: unknown;
  amount2D: unknown;
  prices3d: Map<number, PriceSelections3dRow>;
  prices4d: Map<number, PriceSelections4dRow>;
  /** Users that still exist, with their agent (0 = none). Lines of deleted users win but are not credited. */
  userAgents: Map<number, number>;
  /** agent_commision rules per agent, for the sub-category's first price table (PHP lookup). */
  agentRules: Map<number, AgentCommisionRow[]>;
  /**
   * PHP never pays 1D/2D agent win commission (its loop iterates over the
   * fields of each ticket instead of the numbers — plan D16). Off = PHP behaviour.
   */
  payWinCommission1D2D: boolean;
}

export function planDigitSettlement(input: DigitSettlementInput): SettlementPlan {
  const plan = emptyPlan();
  const draw = input.winningNumber;
  const last3 = draw.slice(-3);
  const target1D: Record<string, string> = { A: last3[0] ?? '', B: last3[1] ?? '', C: last3[2] ?? '' };
  const target2D: Record<string, string> = {
    AB: `${last3[0] ?? ''}${last3[1] ?? ''}`,
    BC: `${last3[1] ?? ''}${last3[2] ?? ''}`,
    AC: `${last3[0] ?? ''}${last3[2] ?? ''}`,
  };
  const tiers3d = { abc: last3, bc: last3.slice(1, 3), c: last3.slice(2, 3) };
  const tiers4d = { abcd: draw, bcd: draw.slice(1, 4), cd: draw.slice(2, 4), d: draw.slice(3, 4) };
  const amount1D = phpInt(input.amount1D);
  const amount2D = phpInt(input.amount2D);

  for (const line of input.lines) {
    const userExists = input.userAgents.has(line.user_id);
    const agentId = input.userAgents.get(line.user_id) ?? 0;
    const rules = agentId ? (input.agentRules.get(agentId) ?? []) : [];
    const number = String(line.number);
    const count = money(line.count);
    let win = money(0);
    let commissionRate: Money | null = null;
    let commissionUpdate: Omit<WinCommissionUpdate, 'rate' | 'agentId' | 'userId'> | null = null;

    if (line.game_type === '1D' || line.game_type === '2D') {
      const targets = line.game_type === '1D' ? target1D : target2D;
      const target = targets[line.selected_position] ?? '';
      if (phpLooseEquals(number, target)) {
        win = count.times(line.game_type === '1D' ? amount1D : amount2D);
        if (input.payWinCommission1D2D && rules[0]) {
          commissionRate = phpInt(line.game_type === '1D' ? rules[0]['1d_win_com'] : rules[0]['2d_win_com']);
          commissionUpdate = { position: line.selected_position, number };
        }
      }
    } else if (line.game_type === '3D') {
      // PHP: prize needs the price row; agent commission needs only the rule (checked separately).
      const priceId = line['3d_id'];
      const tier =
        number.slice(-3) === tiers3d.abc
          ? 'abc'
          : number.slice(-2) === tiers3d.bc
            ? 'bc'
            : number.slice(-1) === tiers3d.c
              ? 'c'
              : null;
      const row = priceId === null ? undefined : input.prices3d.get(priceId);
      if (tier && row) win = count.times(phpInt(row[`win_amount_${tier}`]));
      const rule = priceId === null ? undefined : rules.find((r) => r['3d_price_selection_id'] === priceId);
      if (tier && rule) {
        commissionRate = money(rule[`win_amount_${tier}_com`]);
        commissionUpdate = { position: 'ABC', number, priceColumn: '3d_id', priceId: priceId! };
      }
    } else if (line.game_type === '4D') {
      const priceId = line['4d_id'];
      const tier =
        number.slice(-4) === tiers4d.abcd
          ? 'abcd'
          : number.slice(-3) === tiers4d.bcd
            ? 'bcd'
            : number.slice(-2) === tiers4d.cd
              ? 'cd'
              : number.slice(-1) === tiers4d.d
                ? 'd'
                : null;
      const row = priceId === null ? undefined : input.prices4d.get(priceId);
      if (tier && row) win = count.times(phpInt(row[`win_amount_${tier}`]));
      const rule = priceId === null ? undefined : rules.find((r) => r['4d_price_selection_id'] === priceId);
      if (tier && rule) {
        commissionRate = money(rule[`win_amount_${tier}_com`]);
        commissionUpdate = { position: 'ABCD', number, priceColumn: '4d_id', priceId: priceId! };
      }
    }

    if (win.greaterThan(0)) plan.lineWinnings.set(line.id, win);
    if (!userExists) continue;
    if (win.greaterThan(0))
      credit(plan, line.user_id, agentId).winnings = credit(plan, line.user_id, agentId).winnings.plus(win);
    if (agentId && commissionRate && commissionUpdate && commissionRate.greaterThan(0)) {
      const entry = credit(plan, line.user_id, agentId);
      entry.commission = entry.commission.plus(count.times(commissionRate));
      plan.winCommissionUpdates.push({ agentId, userId: line.user_id, rate: commissionRate, ...commissionUpdate });
    }
  }
  return plan;
}

/** PHP process_state_winner(): stake × 2 when the last N digits match (position = "1D".."4D"). */
export function planStateSettlement(
  winningNumber: string,
  lines: DigitsPrizeselectionRow[],
  users: Set<number>,
): SettlementPlan {
  const plan = emptyPlan();
  const digits: Record<string, number> = { '1D': 1, '2D': 2, '3D': 3, '4D': 4 };
  for (const line of lines) {
    const n = digits[line.selected_position];
    if (!n || winningNumber.slice(-n) !== String(line.number)) continue;
    const win = legacyMoney(line.amount).times(2);
    if (!win.greaterThan(0)) continue;
    plan.lineWinnings.set(line.id, win);
    if (users.has(line.user_id)) {
      const entry = credit(plan, line.user_id, 0);
      entry.winnings = entry.winnings.plus(win);
    }
  }
  return plan;
}

// ---------------------------------------------------------------------------
// Kubera (positions A–J)
// ---------------------------------------------------------------------------

export interface KuberaSettlementInput {
  numbers: Record<string, string>;
  lines: KuberaPrizeselectionRow[];
  /** win_amount of the ADMIN kubera_tickets row (PHP uses it for everyone). */
  winAmount: unknown;
  userAgents: Map<number, number>;
  /** win_commission of the agent's first agent_commission_kubera row. */
  agentWinCommission: Map<number, Money>;
}

export function planKuberaSettlement(input: KuberaSettlementInput): SettlementPlan {
  const plan = emptyPlan();
  const winAmount = phpInt(input.winAmount);
  for (const line of input.lines) {
    const target = input.numbers[line.selected_position];
    if (target === undefined || target !== String(line.number)) continue;
    const win = money(line.count).times(winAmount);
    if (!win.greaterThan(0)) continue;
    plan.lineWinnings.set(line.id, win);
    if (!input.userAgents.has(line.user_id)) continue;

    const agentId = input.userAgents.get(line.user_id) ?? 0;
    const entry = credit(plan, line.user_id, agentId);
    entry.winnings = entry.winnings.plus(win);
    const rate = agentId ? input.agentWinCommission.get(agentId) : undefined;
    if (rate && rate.greaterThan(0)) {
      entry.commission = entry.commission.plus(money(line.count).times(rate));
      plan.winCommissionUpdates.push({
        agentId,
        userId: line.user_id,
        position: line.selected_position,
        number: String(line.number),
        rate,
      });
    }
  }
  return plan;
}
