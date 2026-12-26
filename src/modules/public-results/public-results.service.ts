import { cache } from '../../common/cache.js';
import { now, parseDateTime, today } from '../../common/time.js';
import {
  publicResultsRepository,
  type PublicDrawFilter,
  type PublicDrawRow,
} from '../../db/repositories/public-results.repository.js';
import { KUBERA_POSITIONS, type KuberaNumbers } from '../../db/repositories/results.repository.js';

/** How far back the public websites can look (owner 2026-12-25). */
export const PUBLIC_RESULTS_YEARS = 15;

/** Today is short: the websites wait for a result right after its draw time. Earlier days change only when corrected. */
const TODAY_TTL_SECONDS = 5;
const PAST_TTL_SECONDS = 300;
const GAMES_TTL_SECONDS = 300;

export type PublicGameType = 'digits' | 'kubera';

export interface PublicGame {
  id: number;
  name: string;
  type: PublicGameType;
}

export interface PublicDraw {
  drawTime: string;
  /** Digit games: the winning number; null = not declared. Always null for Kubera. */
  number: string | null;
  /** Kubera: one digit per position A–J; null = not declared. Always null for digit games. */
  positions: KuberaNumbers | null;
}

export type PublicGameResults = PublicGame & { draws: PublicDraw[] };

export const earliestPublicDate = (): string => now().minus({ years: PUBLIC_RESULTS_YEARS }).toFormat('yyyy-MM-dd');

export const publicResultsMaxAge = (date: string): number => (date === today() ? TODAY_TTL_SECONDS : PAST_TTL_SECONDS);

export function listPublicGames(): Promise<PublicGame[]> {
  return cache.getOrLoad('public-results:games', GAMES_TTL_SECONDS, async () =>
    (await publicResultsRepository.listGames()).map((g) => ({
      id: g.id,
      name: g.sub_category.trim(),
      type: g.category === '3' ? ('kubera' as const) : ('digits' as const),
    })),
  );
}

const digitResults = async (draws: PublicDrawRow[]) =>
  new Map(
    (await publicResultsRepository.digitResultsOf(draws.map((d) => d.id))).map((r) => [r.game_name, r.winning_numbers]),
  );

const kuberaResults = async (draws: PublicDrawRow[]) =>
  new Map(
    (await publicResultsRepository.kuberaResultsOf(draws.map((d) => d.id))).map((r) => [
      r.game_name,
      Object.fromEntries(
        KUBERA_POSITIONS.map((p) => [p, r[`winning_numbers_${p.toLowerCase()}` as keyof typeof r]]),
      ) as KuberaNumbers,
    ]),
  );

type DatedDraw = PublicDrawRow & { result: PublicDraw };

/** Draws of a period with their declared result or null. */
async function drawsWithResults(type: PublicGameType, filter: PublicDrawFilter): Promise<DatedDraw[]> {
  if (type === 'digits') {
    const draws = await publicResultsRepository.listDigitDraws(filter);
    const results = await digitResults(draws);
    return draws.map((d) => ({
      ...d,
      result: { drawTime: d.drawTime, number: results.get(String(d.id)) ?? null, positions: null },
    }));
  }
  const draws = await publicResultsRepository.listKuberaDraws(filter);
  const results = await kuberaResults(draws);
  return draws.map((d) => ({
    ...d,
    result: { drawTime: d.drawTime, number: null, positions: results.get(String(d.id)) ?? null },
  }));
}

function groupByGame(type: PublicGameType, draws: DatedDraw[]): PublicGameResults[] {
  const games = new Map<number, PublicGameResults>();
  for (const draw of draws) {
    const game = games.get(draw.gameId) ?? { id: draw.gameId, name: draw.gameName.trim(), type, draws: [] };
    game.draws.push(draw.result);
    games.set(draw.gameId, game);
  }
  return [...games.values()];
}

/** Every game with a draw on `date`, each draw with its declared result or null. */
export function resultsOfDate(date: string): Promise<PublicGameResults[]> {
  return cache.getOrLoad(`public-results:date:${date}`, publicResultsMaxAge(date), async () => {
    const filter = { from: date, to: date };
    const [digits, kubera] = await Promise.all([
      drawsWithResults('digits', filter),
      drawsWithResults('kubera', filter),
    ]);
    return [...groupByGame('digits', digits), ...groupByGame('kubera', kubera)];
  });
}

export type ChartPeriod = 'week' | 'month';

/** First and last day of the week (Monday to Sunday) or month that holds `date`. */
export function chartRange(period: ChartPeriod, date: string): { from: string; to: string } {
  const day = parseDateTime(`${date} 00:00:00`);
  return { from: day.startOf(period).toFormat('yyyy-MM-dd'), to: day.endOf(period).toFormat('yyyy-MM-dd') };
}

export interface PublicChartDay {
  date: string;
  draws: PublicDraw[];
}

/** One game's draws of a week or month, by day; days without draws are left out. */
export async function chartOf(gameId: number, from: string, to: string): Promise<PublicChartDay[]> {
  const game = (await listPublicGames()).find((g) => g.id === gameId);
  if (!game) return [];
  // draws exist only up to today; tomorrow's may already be created
  const last = to < today() ? to : today();
  return cache.getOrLoad(`public-results:chart:${gameId}:${from}:${last}`, publicResultsMaxAge(last), async () => {
    const days = new Map<string, PublicDraw[]>();
    for (const draw of await drawsWithResults(game.type, { from, to: last, gameId }))
      days.set(draw.drawDate, [...(days.get(draw.drawDate) ?? []), draw.result]);
    return [...days].map(([date, draws]) => ({ date, draws }));
  });
}
