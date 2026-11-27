import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Guard for the "never modify existing tables" rule: migrations may only
 * create / alter / drop tables whose names start with `api_`, the table name
 * must be a string literal (so it can be checked), and raw SQL is forbidden.
 */
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../src/db/migrations');
const SCHEMA_METHODS = 'createTable|createTableIfNotExists|alterTable|table|dropTable|dropTableIfExists|renameTable';
const LITERAL_CALL = new RegExp(`\\.schema\\.(${SCHEMA_METHODS})\\(\\s*['"\`]([^'"\`]+)['"\`]`, 'g');
const ANY_CALL = new RegExp(`\\.schema\\.(${SCHEMA_METHODS})\\(`, 'g');

describe('migrations', () => {
  const files = readdirSync(dir).filter((file) => file.endsWith('.ts'));

  it('exist', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    it(`${file} only touches api_* tables`, () => {
      const source = readFileSync(path.join(dir, file), 'utf8');
      const rawSql = [...source.matchAll(/\.raw\(\s*`([\s\S]*?)`/g)].map(([, sql]) => sql.trim());
      expect(rawSql, `${file}: raw SQL must use a static template string`).toHaveLength(
        [...source.matchAll(/\.raw\(/g)].length,
      );
      for (const sql of rawSql) {
        expect(sql, `${file}: raw SQL may only insert into api_* tables`).toMatch(/^INSERT\s+INTO\s+api_[a-z0-9_]+\b/i);
        expect(sql, `${file}: raw SQL must be a single statement`).not.toContain(';');
      }

      const literalCalls = [...source.matchAll(LITERAL_CALL)];
      const allCalls = [...source.matchAll(ANY_CALL)];
      expect(literalCalls.length, `${file}: every schema call needs a literal table name`).toBe(allCalls.length);

      for (const [, method, table] of literalCalls) {
        expect(table, `${file}: ${method}('${table}')`).toMatch(/^api_/);
      }
    });
  }
});
