import { currentDateTime, today, addDays } from '../../common/time.js';
import { db } from '../../db/knex.js';
import { logger } from '../../logging/logger.js';

/**
 * Owner 2026-12-13 (agent dashboard: new customers this week / this month). The PHP users table has
 * no sign-up date, so api_customer_joins records, from the day it was created, when a customer
 * signed up and when they were linked to their agent. Recording is best-effort: a failure is
 * logged and never stops a sign-up or a customer update.
 */

const JOINS_SINCE_KEY = 'customer_joins_since';

/** A customer signed up (with the agent of their referral code, if any). */
export async function recordSignup(userId: number, agentId: number | null) {
  const at = currentDateTime();
  try {
    await db('api_customer_joins')
      .insert({ user_id: userId, signed_up_at: at, agent_id: agentId, agent_linked_at: agentId ? at : null })
      .onConflict('user_id')
      .merge();
  } catch (error) {
    logger.warn({ err: error, userId }, 'customer join date not recorded');
  }
}

/** An admin changed the customer's agent (null = no agent). */
export async function recordAgentLink(userId: number, agentId: number | null) {
  try {
    await db('api_customer_joins')
      .insert({
        user_id: userId,
        signed_up_at: null,
        agent_id: agentId,
        agent_linked_at: agentId ? currentDateTime() : null,
      })
      .onConflict('user_id')
      .merge(['agent_id', 'agent_linked_at']);
  } catch (error) {
    logger.warn({ err: error, userId }, 'customer agent link date not recorded');
  }
}

/** Monday of this week and the 1st of this month (IST dates). */
function periodStarts() {
  const day = today();
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return { week: addDays(day, -((weekday + 6) % 7)), month: `${day.slice(0, 8)}01` };
}

/**
 * Customers of the agent who joined (were linked to the agent) this week and this month, and the
 * day the recording started (null: not recorded on this server yet).
 */
export async function agentNewCustomers(agentId: number) {
  const { week, month } = periodStarts();
  try {
    const [since, row] = await Promise.all([
      db('api_settings').where('key', JOINS_SINCE_KEY).first(),
      db('api_customer_joins as j')
        .join('users as u', 'u.id', 'j.user_id')
        .where('u.agent_id', agentId)
        .where('j.agent_id', agentId)
        .select(
          db.raw('SUM(j.agent_linked_at >= ?) AS week', [`${week} 00:00:00`]),
          db.raw('SUM(j.agent_linked_at >= ?) AS month', [`${month} 00:00:00`]),
        )
        .first(),
    ]);
    const r = row as { week?: string | number | null; month?: string | number | null } | undefined;
    return {
      week: Number(r?.week ?? 0),
      month: Number(r?.month ?? 0),
      weekFrom: week,
      monthFrom: month,
      since: (since as { value?: string } | undefined)?.value ?? null,
    };
  } catch (error) {
    logger.warn({ err: error, agentId }, 'new customers not counted');
    return { week: 0, month: 0, weekFrom: week, monthFrom: month, since: null };
  }
}

/** When each customer joined the agent (customer id → date), for My customers. */
export async function joinDates(userIds: number[]) {
  if (!userIds.length) return new Map<number, { signedUpAt: string | null; agentLinkedAt: string | null }>();
  try {
    const rows = (await db('api_customer_joins')
      .whereIn('user_id', userIds)
      .select('user_id', 'signed_up_at', 'agent_linked_at')) as {
      user_id: number;
      signed_up_at: string | null;
      agent_linked_at: string | null;
    }[];
    return new Map(
      rows.map((r) => [Number(r.user_id), { signedUpAt: r.signed_up_at, agentLinkedAt: r.agent_linked_at }]),
    );
  } catch (error) {
    logger.warn({ err: error }, 'join dates not read');
    return new Map<number, { signedUpAt: string | null; agentLinkedAt: string | null }>();
  }
}
