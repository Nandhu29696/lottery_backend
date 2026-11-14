import { legacyMoney, money, type Money } from '../../common/money.js';
import { db } from '../../db/knex.js';
import { agentCommissionsRepository } from '../../db/repositories/agents.repository.js';
import type {
  AgentCommisionRow,
  Lottery3dRow,
  PriceSelections3dRow,
  PriceSelections4dRow,
} from '../../db/schema.generated.js';

/**
 * Prices and agent commission for one digit draw (sub-category) and one agent
 * scope, mirroring the lookups in PHP submitdigitsPrizeSelection_new():
 *   lottery_admin = 3d_lottery(category = sub, agent_id = 0)
 *   lottery_agent = 3d_lottery(category = sub, agent_id = agent) — falls back to admin
 *   admin 3D/4D rows keyed by normalised type_name, agent rows keyed by id
 *   commission rules = agent_commision(agent, lottery_id = admin table id)
 */

export type DigitType = '1D' | '2D' | '3D' | '4D';

export interface DigitPricing {
  agentId: number;
  adminTable?: Lottery3dRow;
  agentTable?: Lottery3dRow;
  /** Price table the customer sees (agent table if it exists, else admin). */
  customerTable?: Lottery3dRow;
  admin3dByName: Map<string, PriceSelections3dRow>;
  admin4dByName: Map<string, PriceSelections4dRow>;
  agent3dById: Map<number, PriceSelections3dRow>;
  agent4dById: Map<number, PriceSelections4dRow>;
  /** 3D/4D price rows sellable for this sub-category (v1 validation), by id. */
  sellable3d: Map<number, PriceSelections3dRow>;
  sellable4d: Map<number, PriceSelections4dRow>;
  rules: AgentCommisionRow[];
}

const typeKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

export async function loadDigitPricing(subCategory: string, agentId: number): Promise<DigitPricing> {
  const tables = await db<Lottery3dRow>('3d_lottery')
    .where('category', subCategory)
    .whereIn('agent_id', agentId > 0 ? [0, agentId] : [0])
    .orderBy('id');
  const adminTable = tables.find((t) => t.agent_id === 0);
  const agentTable = tables.find((t) => t.agent_id === agentId);

  const [admin3d, agent3d, admin4d, agent4d, rules] = await Promise.all([
    adminTable
      ? db<PriceSelections3dRow>('3d_price_selections')
          .where({ lottery_id: String(adminTable.id), agent_id: 0 })
          .orderBy('id')
      : [],
    agentTable
      ? db<PriceSelections3dRow>('3d_price_selections')
          .where({ lottery_id: String(agentTable.id), agent_id: agentId })
          .orderBy('id')
      : [],
    adminTable
      ? db<PriceSelections4dRow>('4d_price_selections').where({ lottery_id: adminTable.id, agent_id: 0 }).orderBy('id')
      : [],
    agentTable
      ? db<PriceSelections4dRow>('4d_price_selections')
          .where({ lottery_id: agentTable.id, agent_id: agentId })
          .orderBy('id')
      : [],
    agentId > 0 && adminTable ? agentCommissionsRepository.listDigitRules(agentId, adminTable.id) : [],
  ]);

  // Rows a customer of this scope can buy: those of the table getDigitGames shows,
  // whose tier belongs to this sub-category.
  const customerTable = agentTable ?? adminTable;
  const tierIds = new Set(
    (await db('3d_4d_types').select('id').where('category_id', Number(subCategory))).map((t: { id: number }) => t.id),
  );
  const sellableFrom = <T extends { id: number; type_id: number; lottery_id: string | number; agent_id: number }>(
    rows: T[],
  ) =>
    new Map(
      rows
        .filter((r) => customerTable && String(r.lottery_id) === String(customerTable.id) && tierIds.has(r.type_id))
        .map((r) => [r.id, r] as const),
    );
  const customerRows3d = customerTable === agentTable ? agent3d : admin3d;
  const customerRows4d = customerTable === agentTable ? agent4d : admin4d;

  return {
    agentId,
    adminTable,
    agentTable,
    customerTable,
    admin3dByName: new Map(admin3d.map((r) => [typeKey(r.type_name), r])),
    admin4dByName: new Map(admin4d.map((r) => [typeKey(r.type_name), r])),
    agent3dById: new Map(agent3d.map((r) => [r.id, r])),
    agent4dById: new Map(agent4d.map((r) => [r.id, r])),
    sellable3d: sellableFrom(customerRows3d),
    sellable4d: sellableFrom(customerRows4d),
    rules,
  };
}

const DEFAULT_RULE = { '1d_com': '0', '2d_com': '0', '3d_com': '0', '4d_com': '0' };

/** PHP: count × (configured commission + agent price − admin price). */
export function digitTicketCommission(
  pricing: DigitPricing,
  type: string,
  count: number,
  priceId: number | null,
): Money {
  let extra = money(0);
  let rate: Money;

  if (type === '1D' || type === '2D') {
    const column = type === '1D' ? '1D_price' : '2D_price';
    const adminPrice = legacyMoney(pricing.adminTable?.[column]);
    const agentPrice = pricing.agentTable ? legacyMoney(pricing.agentTable[column]) : adminPrice;
    extra = agentPrice.minus(adminPrice);
    const rule = pricing.rules[0] ?? DEFAULT_RULE;
    rate = legacyMoney(type === '1D' ? rule['1d_com'] : rule['2d_com']);
  } else if (type === '3D' && priceId !== null) {
    const agentRow = pricing.agent3dById.get(priceId);
    if (agentRow) {
      const adminRow = pricing.admin3dByName.get(typeKey(agentRow.type_name));
      extra = legacyMoney(agentRow.ticket_price).minus(legacyMoney(adminRow?.ticket_price));
    }
    rate = legacyMoney(pricing.rules.find((r) => r['3d_price_selection_id'] === priceId)?.['3d_com']);
  } else if (type === '4D' && priceId !== null) {
    const agentRow = pricing.agent4dById.get(priceId);
    if (agentRow) {
      const adminRow = pricing.admin4dByName.get(typeKey(agentRow.type_name));
      extra = legacyMoney(agentRow.ticket_price).minus(legacyMoney(adminRow?.ticket_price));
    }
    rate = legacyMoney(pricing.rules.find((r) => r['4d_price_selection_id'] === priceId)?.['4d_com']);
  } else {
    return money(0);
  }
  return money(count).times(rate.plus(extra));
}

/** Unit price the server charges (v1): customer table for 1D/2D, the sellable tier row for 3D/4D. */
export function digitUnitPrice(pricing: DigitPricing, type: DigitType, priceId: number | null): Money | null {
  if (type === '1D' || type === '2D') {
    const table = pricing.customerTable;
    return table ? legacyMoney(table[type === '1D' ? '1D_price' : '2D_price']) : null;
  }
  const row = priceId === null ? undefined : (type === '3D' ? pricing.sellable3d : pricing.sellable4d).get(priceId);
  return row ? legacyMoney(row.ticket_price) : null;
}
