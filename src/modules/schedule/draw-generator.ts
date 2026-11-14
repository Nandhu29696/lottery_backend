import type { Knex } from 'knex';
import { addDays, currentDateTime, normalizeTime } from '../../common/time.js';
import { CATEGORY } from '../../db/repositories/catalogue.repository.js';
import type { LotterydigitgamesRow } from '../../db/schema.generated.js';

/**
 * Draw generation shared by the admin "create day" action (Phase 9) and the
 * daily scheduler (Phase 10). Same 21 Kubera slots as PHP Auth::add_kubera_newgame
 * (cron) and Lottery_games::add_kubera_newgame (admin button).
 */
export const KUBERA_SLOTS: readonly { start: string; end: string; draw: string }[] = [
  { start: '09:00', draw: '10:00', end: '09:57' },
  { start: '10:00', draw: '10:20', end: '10:17' },
  { start: '10:20', draw: '10:40', end: '10:37' },
  { start: '10:40', draw: '11:20', end: '11:17' },
  { start: '11:20', draw: '11:40', end: '11:37' },
  { start: '11:40', draw: '12:20', end: '12:17' },
  { start: '12:20', draw: '12:40', end: '12:37' },
  { start: '12:40', draw: '13:20', end: '13:17' },
  { start: '13:20', draw: '13:40', end: '13:37' },
  { start: '13:40', draw: '14:20', end: '14:17' },
  { start: '14:20', draw: '14:40', end: '14:37' },
  { start: '14:40', draw: '15:20', end: '15:17' },
  { start: '15:20', draw: '15:40', end: '15:37' },
  { start: '15:40', draw: '16:20', end: '16:17' },
  { start: '16:20', draw: '16:40', end: '16:37' },
  { start: '16:40', draw: '17:20', end: '17:17' },
  { start: '17:20', draw: '17:40', end: '17:37' },
  { start: '17:40', draw: '18:20', end: '18:17' },
  { start: '18:20', draw: '18:40', end: '18:37' },
  { start: '18:40', draw: '19:20', end: '19:17' },
  { start: '19:20', draw: '19:40', end: '19:37' },
];

export interface GenerationResult {
  subCategoryId: number;
  created: number;
  skipped: boolean;
}

/**
 * Creates the 21 Kubera draws of `date` for each sub-category that has none yet
 * on that date (PHP cron rule; a day that already has draws is left untouched).
 * Run inside a transaction; the sub-category rows are locked so two runs cannot
 * both insert a day.
 */
export async function generateKuberaDraws(
  date: string,
  subCategoryIds: number[] | 'all',
  trx: Knex.Transaction,
): Promise<GenerationResult[]> {
  const query = trx('ticket_category').select('id').where('category', CATEGORY.KUBERA).orderBy('id').forUpdate();
  if (subCategoryIds !== 'all') query.whereIn('id', subCategoryIds);
  const subCategories = (await query) as { id: number }[];

  const results: GenerationResult[] = [];
  for (const { id } of subCategories) {
    const existing = await trx('kubera_lotterygames')
      .where({ draw_date: date, sub_category: String(id) })
      .first();
    if (existing) {
      results.push({ subCategoryId: id, created: 0, skipped: true });
      continue;
    }
    const createdAt = currentDateTime();
    await trx('kubera_lotterygames').insert(
      KUBERA_SLOTS.map((slot) => ({
        category: CATEGORY.KUBERA,
        sub_category: String(id),
        draw_date: date,
        draw_time: slot.draw,
        start_time: slot.start,
        end_time: slot.end,
        created_at: createdAt,
      })),
    );
    results.push({ subCategoryId: id, created: KUBERA_SLOTS.length, skipped: false });
  }
  return results;
}

// ---------------------------------------------------------------------------
// Digit draws from the templates (PHP Auth::add_digit_newgame, cron 00:05)
// ---------------------------------------------------------------------------

export interface ExpectedDraw {
  templateId: number;
  category: string;
  sub_category: string;
  draw_date: string;
  start_time: string;
  end_time: string;
  draw_time: string;
}

const hms = (t: string) => normalizeTime(t);

/**
 * The draws the PHP cron creates when it runs on `date`: one per template whose
 * start_date has arrived; dated the next day when the booking window crosses
 * midnight (start_time >= end_time, PHP string comparison), otherwise `date`.
 */
export async function expectedDigitDraws(date: string, executor: Knex | Knex.Transaction): Promise<ExpectedDraw[]> {
  const templates = (await executor('lotterydigitgames').orderBy('id')) as LotterydigitgamesRow[];
  return templates
    .filter((t) => date >= String(t.start_date))
    .map((t) => ({
      templateId: t.id,
      category: String(t.category),
      sub_category: String(t.sub_category),
      draw_date: hms(t.start_time) >= hms(t.end_time) ? addDays(date, 1) : date,
      start_time: hms(t.start_time),
      end_time: hms(t.end_time),
      draw_time: hms(t.draw_time),
    }));
}

const drawKey = (d: Omit<ExpectedDraw, 'templateId'>) =>
  [d.category, d.sub_category, d.draw_date, hms(d.start_time), hms(d.end_time), hms(d.draw_time)].join('|');

/** Existing lotterygames rows matching the expected draws, counted per PHP duplicate key. */
async function countExisting(expected: ExpectedDraw[], executor: Knex | Knex.Transaction) {
  const dates = [...new Set(expected.map((e) => e.draw_date))];
  const rows = dates.length
    ? ((await executor('lotterygames')
        .select('category', 'sub_category', 'draw_date', 'start_time', 'end_time', 'draw_time')
        .whereIn('draw_date', dates)) as Omit<ExpectedDraw, 'templateId'>[])
    : [];
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(drawKey(row), (counts.get(drawKey(row)) ?? 0) + 1);
  return counts;
}

/** Creates the missing digit draws of `date` (rows that already exist are skipped, like PHP). */
export async function generateDigitDraws(date: string, trx: Knex.Transaction) {
  // Serialise generators (worker + manual trigger) on the template table.
  await trx('lotterydigitgames').select('id').forUpdate();
  const expected = await expectedDigitDraws(date, trx);
  const existing = await countExisting(expected, trx);
  const missing = expected.filter((e) => !existing.has(drawKey(e)));
  if (missing.length) {
    const createdAt = currentDateTime();
    await trx('lotterygames').insert(missing.map(({ templateId: _t, ...row }) => ({ ...row, created_at: createdAt })));
  }
  return { expected: expected.length, created: missing.length, createdDraws: missing };
}

/** Shadow check: are the draws PHP should have created for `date` there, exactly once? */
export async function checkDigitDraws(date: string, executor: Knex | Knex.Transaction) {
  const expected = await expectedDigitDraws(date, executor);
  const existing = await countExisting(expected, executor);
  return {
    expected: expected.length,
    missing: expected.filter((e) => !existing.has(drawKey(e))),
    duplicated: expected.filter((e) => (existing.get(drawKey(e)) ?? 0) > 1),
  };
}

/** Shadow check: does every Kubera sub-category have exactly the 21 PHP slots on `drawDate`? */
export async function checkKuberaDraws(drawDate: string, executor: Knex | Knex.Transaction) {
  const subCategories = (await executor('ticket_category').select('id').where('category', CATEGORY.KUBERA)) as {
    id: number;
  }[];
  const rows = (await executor('kubera_lotterygames')
    .select('sub_category', 'start_time', 'end_time', 'draw_time')
    .where('draw_date', drawDate)) as {
    sub_category: string;
    start_time: string;
    end_time: string;
    draw_time: string;
  }[];
  const problems: { subCategoryId: number; missing: string[]; unexpected: string[]; duplicated: string[] }[] = [];
  for (const { id } of subCategories) {
    const slots = rows
      .filter((r) => String(r.sub_category) === String(id))
      .map((r) => `${hms(r.start_time)}-${hms(r.end_time)}-${hms(r.draw_time)}`);
    const wanted = KUBERA_SLOTS.map((s) => `${hms(s.start)}-${hms(s.end)}-${hms(s.draw)}`);
    const missing = wanted.filter((w) => !slots.includes(w));
    const unexpected = slots.filter((s) => !wanted.includes(s));
    const duplicated = [...new Set(slots.filter((s, i) => slots.indexOf(s) !== i))];
    if (missing.length || unexpected.length || duplicated.length)
      problems.push({ subCategoryId: id, missing, unexpected, duplicated });
  }
  return { subCategories: subCategories.length, draws: rows.length, problems };
}
