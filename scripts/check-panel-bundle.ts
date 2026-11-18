/**
 * Phase A9: the built panel (admin-ui/dist) must not contain any server secret.
 * Runs after `npm run build:admin`; exits 1 and names the file when it finds:
 *   - the value of any secret-looking setting of this server's environment / .env
 *     (…SECRET, …PASSWORD, …TOKEN, …KEY, DB_* credentials), or
 *   - private keys, database URLs, or source maps (they would publish the source).
 * Prints only setting NAMES, never the values.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { config } from 'dotenv';

const dist = path.resolve(process.argv[2] ?? 'admin-ui/dist');
config({ quiet: true });

const SECRET_NAME = /(SECRET|PASSWORD|PASS|TOKEN|PRIVATE|API_KEY|_KEY$|DSN|^DB_USER$)/i;
const secrets = Object.entries(process.env)
  .filter(([name, value]) => SECRET_NAME.test(name) && typeof value === 'string' && value.trim().length >= 8)
  .map(([name, value]) => ({ name, value: value!.trim() }));
const PATTERNS: [string, RegExp][] = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['database URL', /\b(?:mysql|mariadb|postgres|redis):\/\/[^\s'"]*@/i],
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
}

const found: string[] = [];
for (const file of files(dist)) {
  const rel = path.relative(dist, file);
  if (rel.endsWith('.map')) found.push(`${rel}: source map in the build`);
  if (!/\.(js|css|html|json|txt|svg)$/.test(rel)) continue;
  const text = readFileSync(file, 'utf8');
  for (const s of secrets) if (text.includes(s.value)) found.push(`${rel}: value of ${s.name}`);
  for (const [label, re] of PATTERNS) if (re.test(text)) found.push(`${rel}: ${label}`);
}

if (found.length) {
  console.error(`Panel build contains secrets or source:\n  ${found.join('\n  ')}`);
  process.exit(1);
}
console.log(
  `check-panel-bundle: ${files(dist).length} files, ${secrets.length} secret settings checked — nothing found`,
);
