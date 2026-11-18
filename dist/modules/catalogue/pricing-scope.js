import { usersRepository } from '../../db/repositories/identity.repository.js';
/**
 * Prices are "admin defaults (agent_id 0) + overrides of one agent".
 * Which agent applies depends on who is asking:
 *  - customer  -> the agent that referred them (users.agent_id), else 0
 *  - agent     -> the agent's own prices
 *  - admin     -> admin defaults (0)
 */
export async function agentIdForUser(userId) {
    if (!userId)
        return 0;
    const user = await usersRepository.findById(userId);
    return user?.agent_id ? Number(user.agent_id) : 0;
}
export async function agentIdForPrincipal(principal) {
    if (principal.type === 'customer')
        return agentIdForUser(principal.id);
    if (principal.type === 'agent')
        return principal.id;
    return 0;
}
//# sourceMappingURL=pricing-scope.js.map