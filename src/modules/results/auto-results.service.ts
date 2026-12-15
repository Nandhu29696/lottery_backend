import { addDays, currentDateTime, today } from '../../common/time.js';
import { db } from '../../db/knex.js';
import type { KuberaNumbers } from '../../db/repositories/results.repository.js';
import { auditRepository } from '../../db/repositories/system.repository.js';
import { logActivity } from '../../logging/activity.js';
import { loggers } from '../../logging/logger.js';
import type { Principal, Role, SubjectType } from '../auth/tokens.service.js';
import { AUTO_KEY_PREFIX as KEY_PREFIX, type AutoSettingRow as SettingRow } from './auto-results.settings.js';
import { drawRandomResult, sourceOf, type DrawKind } from './result-source.service.js';
import { declareDigitResult, declareKuberaResult } from './results.service.js';

/**
 * Automatic results (owner 2026-12-14), only for house games whose result the
 * server draws (source "random"); official lotteries are always declared by staff
 * with the official reference.
 *
 * A super admin switches it on per lottery. The worker then, for each draw of that
 * lottery today or yesterday without a result, once BOTH sales have closed
 * (draw_date end_time) and the draw time has passed:
 *  1. draws the number with the same cryptographic generator as the "Draw number"
 *     button (recorded once in api_result_draws; a number drawn earlier stands);
 *  2. declares exactly that number through the normal declaration (same checks,
 *     same settlement, same audit), on behalf of the admin who switched it on;
 *  3. writes an extra audit row "result.auto_declare" (actor system/worker).
 * The number never depends on the tickets sold.
 */

const log = loggers.job;
export interface AutoDeclareReport {
  kind: DrawKind;
  drawId: number;
  status: 'declared' | 'failed';
  value?: string;
  error?: string;
}

const kuberaNumbers = (value: string) =>
  Object.fromEntries(
    value.split(',').map((part) => {
      const [position, digit] = part.split('=');
      return [position, digit];
    }),
  ) as KuberaNumbers;

/**
 * Declares every due draw of the lotteries with automatic results on. Due = no
 * result yet, sales closed and draw time passed (`now`, IST). Runs from the worker
 * every tick; one failing draw does not stop the others.
 */
export async function autoDeclareDue(now = currentDateTime()): Promise<AutoDeclareReport[]> {
  const settings = (await db('api_settings')
    .where('key', 'like', `${KEY_PREFIX}%`)
    .where('value', '1')) as SettingRow[];
  if (!settings.length) return [];
  const day = today();
  const reports: AutoDeclareReport[] = [];

  for (const setting of settings) {
    const [kind, idText] = setting.key.slice(KEY_PREFIX.length).split('.') as [DrawKind, string];
    const subCategoryId = Number(idText);
    if ((kind !== 'digits' && kind !== 'kubera') || !Number.isInteger(subCategoryId)) continue;
    // only server-drawn lotteries; an official one switched over later is left to staff
    if ((await sourceOf(kind, subCategoryId)).source !== 'random') continue;
    if (!setting.updated_by_type || !setting.updated_by_id) continue;
    const actor: Principal = {
      type: setting.updated_by_type as SubjectType,
      id: Number(setting.updated_by_id),
      role: 'super_admin' as Role,
    };

    const [draws, results] =
      kind === 'digits' ? ['lotterygames', 'draw_results'] : ['kubera_lotterygames', 'kubera_draw_results'];
    const due = (await db(`${draws} as g`)
      .where('g.sub_category', String(subCategoryId))
      .whereIn('g.draw_date', [addDays(day, -1), day])
      .whereNotExists(db.from(`${results} as r`).whereRaw('r.game_name = CAST(g.id AS CHAR)').select(db.raw('1')))
      .select('g.id', 'g.draw_date', 'g.end_time', 'g.draw_time')
      .orderBy('g.draw_date')
      .orderBy('g.draw_time')) as { id: number; draw_date: string; end_time: string; draw_time: string }[];

    for (const draw of due) {
      const date = String(draw.draw_date).slice(0, 10);
      const salesClosedAt = `${date} ${draw.end_time}`;
      const drawAt = `${date} ${draw.draw_time}`;
      if (now < salesClosedAt || now < drawAt) continue;
      try {
        const drawn = await drawRandomResult(kind, Number(draw.id), actor);
        if (kind === 'digits') await declareDigitResult(Number(draw.id), drawn.value, actor);
        else await declareKuberaResult(Number(draw.id), kuberaNumbers(drawn.value), actor);
        await auditRepository.record({
          actorType: 'system',
          actorId: 'worker',
          action: 'result.auto_declare',
          entityType: draws,
          entityId: draw.id,
          after: {
            value: drawn.value,
            salesClosedAt,
            drawAt,
            declaredAt: currentDateTime(),
            onBehalfOf: { type: actor.type, id: actor.id },
          },
        });
        logActivity({
          action: 'result.auto_declare',
          actor: { type: 'system', id: 'worker' },
          entity: { type: draws, id: draw.id },
          details: { value: drawn.value },
        });
        reports.push({ kind, drawId: Number(draw.id), status: 'declared', value: drawn.value });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log.warn({ err: error, kind, drawId: draw.id }, 'automatic result failed');
        reports.push({ kind, drawId: Number(draw.id), status: 'failed', error: message });
      }
    }
  }
  return reports;
}
