import { randomBytes } from 'node:crypto';
import type { Knex } from 'knex';
import { db } from './knex.js';

/**
 * Every repository function takes an optional executor so it can run either on
 * the shared pool or inside a caller's transaction (withTransaction).
 */
export type Executor = Knex | Knex.Transaction;

export const exec = (trx?: Executor): Executor => trx ?? db;

/**
 * Legacy columns that store ids as text (transactions.user_name,
 * notifications.user_id, kubera_prizeselection.game_id, draw_results.game_name …)
 * must be compared as strings, exactly as PHP wrote them.
 */
export const legacyRef = (id: string | number): string => String(id);

let sequence = 0;

/**
 * Transaction reference in the PHP style "TXN" + uppercase hex (PHP used uniqid(),
 * which collides under parallel load). Layout (24 chars, column is varchar(50)):
 *   TXN + 11 hex ms timestamp + 4 hex per-process counter + 6 hex random
 * The counter makes ids unique within a process (65,536 per millisecond);
 * the random part keeps cluster processes apart.
 */
export function generateTransactionId(): string {
  sequence = (sequence + 1) & 0xffff;
  const time = Date.now().toString(16).padStart(11, '0');
  const counter = sequence.toString(16).padStart(4, '0');
  return `TXN${time}${counter}${randomBytes(3).toString('hex')}`.toUpperCase();
}
