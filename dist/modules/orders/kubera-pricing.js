import { legacyMoney, money } from '../../common/money.js';
import { db } from '../../db/knex.js';
import { agentCommissionsRepository } from '../../db/repositories/agents.repository.js';
/**
 * Kubera prices for a sub-category and agent scope, as PHP add_kubera_tickets():
 *   admin row  = kubera_tickets(category = sub, agent_id = 0)
 *   agent row  = kubera_tickets(category = sub, agent_id = agent), else the admin price
 *   extra      = agent price − admin price
 *   rate       = first agent_commission_kubera row of the agent (any category, as PHP)
 */
export async function loadKuberaPricing(subCategory, agentId) {
    const rows = await db('kubera_tickets')
        .where('category', subCategory)
        .whereIn('agent_id', agentId > 0 ? [0, agentId] : [0])
        .orderBy('id');
    const admin = rows.find((r) => r.agent_id === 0);
    const agent = agentId > 0 ? rows.find((r) => r.agent_id === agentId) : undefined;
    const adminPrice = legacyMoney(admin?.price_amount);
    const agentPrice = agent ? legacyMoney(agent.price_amount) : adminPrice;
    const rule = agentId > 0 ? await agentCommissionsRepository.findKuberaRule(agentId) : undefined;
    const customerRow = agent ?? admin;
    return {
        agentId,
        extra: agentPrice.minus(adminPrice),
        rate: legacyMoney(rule?.ticket_commission),
        unitPrice: customerRow ? legacyMoney(customerRow.price_amount) : null,
        winAmount: customerRow ? legacyMoney(customerRow.win_amount) : null,
    };
}
export const ZERO_KUBERA_PRICING = { agentId: 0, extra: money(0), rate: money(0) };
//# sourceMappingURL=kubera-pricing.js.map