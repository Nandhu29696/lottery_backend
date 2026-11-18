import { notFound } from '../../common/errors.js';
import { addDays, currentDateTime, today } from '../../common/time.js';
import { db } from '../../db/knex.js';
import type { LotterygamesRow } from '../../db/schema.generated.js';
import { bookingWindow } from '../catalogue/digit-games.service.js';
import { loadDigitPricing } from '../orders/digit-pricing.js';

/**
 * Plan P4: what a shop can sell now. Shops sell on the customer draws at the ADMIN prices
 * (price tables with agent_id = 0). PHP kept a price table per region; whether regions
 * really had different prices can only be seen in the shop database export (decision D10).
 *
 * A digit draw is on sale while its booking window is open (until draw date + end time,
 * the same window as the sale check), one draw per lottery: the one closing first.
 */

export interface ShopDigitDraw {
  draw: LotterygamesRow;
  lottery: string | null;
  closesAt: string;
}

export async function listShopDigitDraws(): Promise<ShopDigitDraw[]> {
  const day = today();
  const nowAt = currentDateTime();
  const subCategories = (await db('3d_lottery')
    .where('agent_id', 0)
    .distinct('category')
    .pluck('category')) as string[];
  if (!subCategories.length) return [];
  const draws = await db<LotterygamesRow>('lotterygames')
    .whereIn('sub_category', subCategories.map(String))
    .where('category', '1')
    .whereBetween('draw_date', [day, addDays(day, 1)]);
  const names = new Map(
    (
      (await db('ticket_category').whereIn('id', subCategories.map(Number)).select('id', 'sub_category')) as {
        id: number;
        sub_category: string;
      }[]
    ).map((c) => [String(c.id), c.sub_category]),
  );
  const best = new Map<string, ShopDigitDraw>();
  for (const draw of draws) {
    const window = bookingWindow({ drawDate: draw.draw_date, startTime: draw.start_time, endTime: draw.end_time });
    if (!(nowAt >= window.opensAt && nowAt < window.closesAt)) continue;
    const current = best.get(String(draw.sub_category));
    if (
      !current ||
      window.closesAt < current.closesAt ||
      (window.closesAt === current.closesAt && draw.id < current.draw.id)
    ) {
      best.set(String(draw.sub_category), {
        draw,
        lottery: names.get(String(draw.sub_category)) ?? null,
        closesAt: window.closesAt,
      });
    }
  }
  return [...best.values()].sort((a, b) => Number(a.draw.sub_category) - Number(b.draw.sub_category));
}

/** Prices and prizes of one digit draw for shops (PHP get_digitgame_details of the shop app). */
export async function shopDigitGameDetails(drawId: number) {
  const draw = await db<LotterygamesRow>('lotterygames').where('id', drawId).first();
  if (!draw || String(draw.category) !== '1') throw notFound('No valid games found');
  const pricing = await loadDigitPricing(String(draw.sub_category), 0);
  const table = pricing.adminTable;
  if (!table) throw notFound('No valid games found');
  const category = await db('ticket_category').where('id', Number(draw.sub_category)).first();
  return {
    draw,
    lottery: (category?.sub_category as string | undefined) ?? null,
    oneD: { ticketPrice: String(table['1D_price'] ?? '0'), winAmount: String(table['1D_amount'] ?? '0') },
    twoD: { ticketPrice: String(table['2D_price'] ?? '0'), winAmount: String(table['2D_amount'] ?? '0') },
    threeD: [...pricing.sellable3d.values()].map((r) => ({
      priceId: r.id,
      name: r.type_name,
      ticketPrice: String(r.ticket_price),
      winAmounts: {
        C: String(r.win_amount_c ?? '0'),
        BC: String(r.win_amount_bc ?? '0'),
        ABC: String(r.win_amount_abc ?? '0'),
      },
    })),
    fourD: [...pricing.sellable4d.values()].map((r) => ({
      priceId: r.id,
      name: r.type_name,
      ticketPrice: String(r.ticket_price),
      winAmounts: {
        D: String(r.win_amount_d ?? '0'),
        CD: String(r.win_amount_cd ?? '0'),
        BCD: String(r.win_amount_bcd ?? '0'),
        ABCD: String(r.win_amount_abcd ?? '0'),
      },
    })),
  };
}
