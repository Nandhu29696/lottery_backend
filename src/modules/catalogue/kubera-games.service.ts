import { Decimal } from 'decimal.js';
import { cache } from '../../common/cache.js';
import { legacyMoney } from '../../common/money.js';
import { addDays, currentTime, normalizeTime, today } from '../../common/time.js';
import { env } from '../../config/env.js';
import { CATEGORY, categoriesRepository, pricesRepository } from '../../db/repositories/catalogue.repository.js';
import { kuberaDrawsRepository } from '../../db/repositories/schedule.repository.js';
import type { KuberaLotterygamesRow, KuberaTicketsRow } from '../../db/schema.generated.js';

/**
 * Active Kubera draw — reproduces PHP Auth::get_kubera_active_games():
 *  - from KUBERA_ROLLOVER_TIME (19:40) until midnight: tomorrow's draws (any time)
 *  - otherwise: today's draws whose draw_time is still ahead
 *  - each draw is paired with its Kubera price row (agent row beats admin row)
 *  - only the earliest draw is returned
 */

export interface ActiveKuberaGame {
  draw: KuberaLotterygamesRow;
  priceAgentId: number;
  /** Raw DECIMAL strings from kubera_tickets. */
  priceAmount: string;
  winAmount: string;
}

async function loadDay(date: string, agentId: number) {
  return cache.getOrLoad(`catalogue:kubera:${agentId}:${date}`, env.CACHE_DEFAULT_TTL_SECONDS, async () => {
    const subCategories = await categoriesRepository.listByCategory(CATEGORY.KUBERA);
    const [draws, prices] = await Promise.all([
      kuberaDrawsRepository.listOnDate(date),
      pricesRepository.listKuberaPrices(
        subCategories.map((s) => s.id),
        agentId,
      ),
    ]);
    return { draws, prices };
  });
}

export async function findActiveKuberaGame(agentId: number): Promise<ActiveKuberaGame | null> {
  const now = currentTime();
  const afterRollover = now >= normalizeTime(env.KUBERA_ROLLOVER_TIME);
  const date = afterRollover ? addDays(today(), 1) : today();
  const { draws, prices } = await loadDay(date, agentId);

  const candidates: ActiveKuberaGame[] = [];
  const byDraw = new Map<number, ActiveKuberaGame>();
  for (const draw of draws) {
    if (!afterRollover && !(normalizeTime(draw.draw_time) > now)) continue;
    for (const price of prices.filter((p: KuberaTicketsRow) => p.category === draw.sub_category)) {
      const entry = {
        draw,
        priceAgentId: price.agent_id,
        priceAmount: price.price_amount,
        winAmount: price.win_amount,
      };
      const existing = byDraw.get(draw.id);
      if (!existing) {
        byDraw.set(draw.id, entry);
        candidates.push(entry);
      } else if (price.agent_id === agentId) {
        Object.assign(existing, entry);
      }
    }
  }
  candidates.sort((a, b) => normalizeTime(a.draw.draw_time).localeCompare(normalizeTime(b.draw.draw_time)));
  return candidates[0] ?? null;
}

/**
 * v1 Kubera booking window: a draw goes on sale when it is first shown as the
 * active game — KUBERA_ROLLOVER_TIME (19:40) the evening before its draw date —
 * and closes at its end_time. (PHP compared only the time of day, which blocked
 * sales from 19:40 to midnight although the app already showed tomorrow's draw.)
 */
export function kuberaBookingWindow(draw: { drawDate: string; endTime: string }) {
  return {
    opensAt: `${addDays(draw.drawDate, -1)} ${normalizeTime(env.KUBERA_ROLLOVER_TIME)}`,
    closesAt: `${draw.drawDate} ${normalizeTime(draw.endTime)}`,
  };
}

/** MySQL CAST(decimal AS UNSIGNED): rounds half up to an integer, as PHP returned it. */
export function castUnsigned(value: string): string {
  return legacyMoney(value).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0);
}
