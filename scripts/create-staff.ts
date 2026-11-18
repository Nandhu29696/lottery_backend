/**
 * Creates a staff account (manager, finance, … — phase A1) in api_staff_users.
 *
 *   npx tsx scripts/create-staff.ts --username manager --role manager
 *   STAFF_NEW_PASSWORD='…' npx tsx scripts/create-staff.ts --username finance --role finance --name "Finance"
 *   npx tsx scripts/create-staff.ts --username ops --role manager,finance      # several roles
 *
 * Staff accounts are Node-only (bcrypt) and cannot log in to the PHP panel; the
 * legacy admin table is not touched. Without STAFF_NEW_PASSWORD a strong random
 * password is generated and printed ONCE. Normal account management goes through
 * the API (POST /api/v1/admin/staff), which enforces the full password policy;
 * this script accepts 8+ characters so test accounts can be set up quickly.
 * Refuses a username already used by an admin, staff member or agent.
 */
import { db } from '../src/db/knex.js';
import { env } from '../src/config/env.js';
import { hashBcrypt } from '../src/modules/auth/passwords.js';
import { generatePassword } from '../src/modules/access/staff.service.js';

const args = new Map(process.argv.slice(2).map((a, i, all) => [a, all[i + 1]] as const));
const username = args.get('--username')?.trim();
const roleKeys = (args.get('--role') ?? '')
  .split(',')
  .map((r) => r.trim())
  .filter(Boolean);
const name = args.get('--name')?.trim() || (username ? username.charAt(0).toUpperCase() + username.slice(1) : '');

try {
  if (!username || !/^[A-Za-z0-9._-]{3,50}$/.test(username)) {
    throw new Error('--username is required (3-50 letters, digits, . _ -)');
  }
  if (!roleKeys.length) throw new Error('--role is required (for example manager, finance or manager,finance)');
  const given = process.env.STAFF_NEW_PASSWORD;
  if (given !== undefined && given.length < 8) throw new Error('STAFF_NEW_PASSWORD must be at least 8 characters');
  const password = given ?? generatePassword();
  const hash = await hashBcrypt(password, env.BCRYPT_ROUNDS);

  const id = await db.transaction(async (trx) => {
    const roles = await trx('api_roles').whereIn('role_key', roleKeys);
    if (roles.length !== roleKeys.length) throw new Error(`unknown role in "${roleKeys.join(',')}" — nothing changed`);
    const taken =
      (await trx('admin').where('username', username).first()) ||
      (await trx('api_staff_users').where('username', username).first()) ||
      (await trx('agents').where('username', username).first());
    if (taken) throw new Error(`the username "${username}" is already used — nothing changed`);

    const [staffId] = await trx('api_staff_users').insert({
      username,
      password_hash: hash,
      name,
      status: 'active',
      must_change_password: given === undefined, // a generated password must be replaced at first login
      created_by_type: 'system',
      created_by_id: 'scripts/create-staff',
    });
    await trx('api_staff_roles').insert(
      roles.map((r: { id: number }) => ({
        subject_type: 'staff',
        subject_id: Number(staffId),
        role_id: r.id,
        assigned_by_type: 'system',
        assigned_by_id: 'scripts/create-staff',
      })),
    );
    await trx('api_audit_log').insert({
      actor_type: 'system',
      actor_id: 'scripts/create-staff',
      action: 'admin.staff.create',
      entity_type: 'api_staff_users',
      entity_id: String(staffId),
      after_json: JSON.stringify({ username, name, roles: roleKeys }),
    });
    return Number(staffId);
  });

  console.log(`created staff #${id} "${username}" (${roleKeys.join(' + ')})`);
  if (!given) console.log(`password (shown once, store it safely): ${password}`);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
