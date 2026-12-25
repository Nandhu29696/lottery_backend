import { cache } from '../../common/cache.js';
import { now, today } from '../../common/time.js';
import { publicResultsRepository, type PublicDrawRow } from '../../db/repositories/public-results.repository.js';
import { KUBERA_POSITIONS, type KuberaNumbers } from '../../db/repositories/results.repository.js';

/** How far back the public websites can look (owner 2026-12-25). */
export const PUBLIC_RESULTS_YEARS = 15;

/** Today changes during the day; earlier days only when a result is corrected. */
const TODAY_TTL_SECONDS = 15;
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

function groupByGame(
  type: PublicGameType,
  draws: PublicDrawRow[],
  resultOf: (drawId: number) => Omit<PublicDraw, 'drawTime'>,
): PublicGameResults[] {
  const games = new Map<number, PublicGameResults>();
  for (const draw of draws) {
    const game = games.get(draw.gameId) ?? { id: draw.gameId, name: draw.gameName.trim(), type, draws: [] };
    game.draws.push({ drawTime: draw.drawTime, ...resultOf(draw.id) });
    games.set(draw.gameId, game);
  }
  return [...games.values()];
}

/** Every game with a draw on `date`, each draw with its declared result or null. */
export function resultsOfDate(date: string): Promise<PublicGameResults[]> {
  return cache.getOrLoad(`public-results:date:${date}`, publicResultsMaxAge(date), async () => {
    const [digitDraws, kuberaDraws] = await Promise.all([
      publicResultsRepository.listDigitDraws(date),
      publicResultsRepository.listKuberaDraws(date),
    ]);
    const [digitRows, kuberaRows] = await Promise.all([
      publicResultsRepository.digitResultsOf(digitDraws.map((d) => d.id)),
      publicResultsRepository.kuberaResultsOf(kuberaDraws.map((d) => d.id)),
    ]);
    const digits = new Map(digitRows.map((r) => [r.game_name, r.winning_numbers]));
    const kubera = new Map(
      kuberaRows.map((r) => [
        r.game_name,
        Object.fromEntries(
          KUBERA_POSITIONS.map((p) => [p, r[`winning_numbers_${p.toLowerCase()}` as keyof typeof r]]),
        ) as KuberaNumbers,
      ]),
    );
    return [
      ...groupByGame('digits', digitDraws, (id) => ({ number: digits.get(String(id)) ?? null, positions: null })),
      ...groupByGame('kubera', kuberaDraws, (id) => ({ number: null, positions: kubera.get(String(id)) ?? null })),
    ];
  });
}
