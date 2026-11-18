/**
 * Payback of a prize table (CUSTOMER_AGENT_SHOP_PLAN.md §5, decision D2): the share
 * of ticket sales a game pays back as winnings on average, when every result is
 * equally likely. Fixed-odds arithmetic only — results are never chosen from bets.
 *
 * Win rules, as settled by settlement-engine.ts:
 *   1D  one position, one digit            → 1 in 10
 *   2D  two positions                       → 1 in 100
 *   3D  last three digits; pays the HIGHEST matching tier only:
 *       ABC 1 in 1,000 · BC (not ABC) 9 in 1,000 · C (not BC) 9 in 100
 *   4D  all four digits, highest tier only:
 *       ABCD 1 in 10,000 · BCD 9 in 10,000 · CD 9 in 1,000 · D 9 in 100
 *   Kubera  one position, one digit         → 1 in 10
 * Agent commission is paid out of the house share (D2), so it is not part of payback.
 */

export type PaybackGame = '1D' | '2D' | '3D' | '4D' | 'KUBERA';
export const PAYBACK_GAMES: readonly PaybackGame[] = ['1D', '2D', '3D', '4D', 'KUBERA'];

/** Chance of each prize of a game, in prize order. */
export const ODDS: Record<PaybackGame, readonly number[]> = {
  '1D': [1 / 10],
  '2D': [1 / 100],
  '3D': [1 / 1000, 9 / 1000, 9 / 100],
  '4D': [1 / 10_000, 9 / 10_000, 9 / 1000, 9 / 100],
  KUBERA: [1 / 10],
};

const num = (value: unknown) => {
  const n = Number(String(value ?? '').trim());
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Expected prize per ticket ÷ ticket price, as a percentage (1 decimal); null without a price. */
export function paybackPercent(game: PaybackGame, price: unknown, prizes: readonly unknown[]): number | null {
  const p = num(price);
  if (!p) return null;
  const expected = ODDS[game].reduce((sum, chance, i) => sum + chance * num(prizes[i]), 0);
  return Math.round((expected / p) * 1000) / 10;
}

/**
 * Whole-rupee prizes for the target with the same ticket price: every prize scaled
 * by the same factor and rounded down, so the result never exceeds the target.
 * A game without any prize gets its first prize sized to the target.
 */
export function suggestedPrizes(
  game: PaybackGame,
  price: unknown,
  prizes: readonly unknown[],
  targetPercent: number,
): string[] | null {
  const p = num(price);
  if (!p) return null;
  const current = paybackPercent(game, p, prizes) ?? 0;
  const odds = ODDS[game];
  if (current <= 0) {
    const first = Math.floor(((targetPercent / 100) * p) / odds[0]!);
    return odds.map((_, i) => (i === 0 ? String(first) : '0'));
  }
  const factor = targetPercent / current;
  const exact = odds.map((_, i) => Math.floor(num(prizes[i]) * factor));
  // rounding down keeps the total at or under the target; trim the top prize if the exact factor overshoots
  while ((paybackPercent(game, p, exact) ?? 0) > targetPercent && exact[0]! > 0) exact[0] = exact[0]! - 1;
  // prefer round figures (₹47,000 rather than ₹47,297) while staying within 1 point of the target
  for (const digits of [2, 3]) {
    const rounded = exact.map((v) => roundDown(v, digits));
    if ((paybackPercent(game, p, rounded) ?? 0) >= targetPercent - 1) return rounded.map(String);
  }
  return exact.map(String);
}

/** Rounds down to `digits` significant figures (47,297 → 47,000 with 2). */
function roundDown(value: number, digits: number): number {
  if (value < 10 ** digits) return value;
  const step = 10 ** (Math.floor(Math.log10(value)) - digits + 1);
  return Math.floor(value / step) * step;
}

/**
 * Lowest whole-rupee ticket price at which the given prizes pay back at most the
 * target — for games whose prizes the seller cannot change (an agent's 1D, 2D and
 * Kubera tickets pay the admin prizes; only the agent's price is theirs).
 */
export function minimumPrice(game: PaybackGame, prizes: readonly unknown[], targetPercent: number): string | null {
  const expected = ODDS[game].reduce((sum, chance, i) => sum + chance * num(prizes[i]), 0);
  if (!expected) return null;
  let price = Math.ceil((expected * 100) / targetPercent - 1e-9);
  while ((paybackPercent(game, price, prizes) ?? 0) > targetPercent) price += 1;
  return String(price);
}

export type PaybackStatus = 'above' | 'on_target' | 'below';

/** Above the target, within 5 points under it, or further below. */
export function paybackStatus(percent: number | null, targetPercent: number): PaybackStatus | null {
  if (percent === null) return null;
  if (percent > targetPercent) return 'above';
  return percent >= targetPercent - 5 ? 'on_target' : 'below';
}

/** Targets from the settings: one target, optional per-game overrides ("4D=65,KUBERA=70"). */
export function parseTargets(defaultPercent: number, overrides: readonly string[]): Record<PaybackGame, number> {
  const targets = Object.fromEntries(PAYBACK_GAMES.map((g) => [g, defaultPercent])) as Record<PaybackGame, number>;
  for (const entry of overrides) {
    const [key, value] = entry.split('=').map((s) => s.trim().toUpperCase());
    const percent = Number(value);
    if (PAYBACK_GAMES.includes(key as PaybackGame) && Number.isFinite(percent) && percent > 0 && percent <= 100) {
      targets[key as PaybackGame] = percent;
    }
  }
  return targets;
}
