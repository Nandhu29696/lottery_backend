/**
 * Creates an admin-panel account in the `admin` table (shared with the PHP panel).
 *
 *   npx tsx scripts/create-admin.ts --username nandhu                 # super admin, random password
 *   npx tsx scripts/create-admin.ts --username ops --role admin       # second admin type (dashboard only)
 *   ADMIN_NEW_PASSWORD='…' npx tsx scripts/create-admin.ts --username nandhu
 *
 * The password is stored as MD5 because the PHP admin login only understands MD5
 * (plan D10) — the account then works in the PHP panel and the Node API. Without
 * ADMIN_NEW_PASSWORD a strong random password is generated and printed ONCE.
 * Refuses an existing username; never changes existing rows.
 */
import { createHash, randomBytes } from 'node:crypto';
import { db } from '../src/db/knex.js';

const args = new Map(process.argv.slice(2).map((a, i, all) => [a, all[i + 1]] as const));
const username = args.get('--username')?.trim();
const role = (args.get('--role') ?? 'super_admin') as 'super_admin' | 'admin';

try {
  if (!username || !/^[A-Za-z0-9._-]{3,50}$/.test(username)) {
    throw new Error('--username is required (3-50 letters, digits, . _ -)');
  }
  if (role !== 'super_admin' && role !== 'admin') throw new Error('--role must be super_admin or admin');

  const given = process.env.ADMIN_NEW_PASSWORD;
  if (given !== undefined && given.length < 10) throw new Error('ADMIN_NEW_PASSWORD must be at least 10 characters');
  // 16 characters from an unambiguous alphabet (no 0/O, 1/l/I)
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#%+=';
  const password = given ?? [...randomBytes(16)].map((b) => alphabet[b % alphabet.length]).join('');

  const id = await db.transaction(async (trx) => {
    if (await trx('admin').where('username', username).forUpdate().first()) {
      throw new Error(`an admin called "${username}" already exists — nothing changed`);
    }
    const [newId] = await trx('admin').insert({
      username,
      password: createHash('md5').update(password).digest('hex'),
      Earned_amount: '0',
      role: role === 'super_admin' ? 1 : 2,
    });
    await trx('api_audit_log').insert({
      actor_type: 'system',
      actor_id: 'scripts/create-admin',
      action: 'admin.account.create',
      entity_type: 'admin',
      entity_id: String(newId),
      after_json: JSON.stringify({ username, role }),
    });
    return Number(newId);
  });

  console.log(`created admin #${id} "${username}" (${role})`);
  if (!given) console.log(`password (shown once, store it safely): ${password}`);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
