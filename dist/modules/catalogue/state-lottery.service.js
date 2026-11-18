import { currentDateTime, currentTime, normalizeTime, today } from '../../common/time.js';
import { pricesRepository } from '../../db/repositories/catalogue.repository.js';
import { digitDrawsRepository } from '../../db/repositories/schedule.repository.js';
/**
 * State lottery (dormant product: `statelottery` is empty and the app hides the
 * boards). Kept contract-complete so the legacy endpoints answer exactly as PHP.
 */
/** PHP getStateLotteryGame: one row per upcoming draw of each configured state lottery. */
export function listStateLotteryGames() {
    return pricesRepository.listStateLotteryGames(today(), currentTime());
}
/** PHP get_statelottery_details: first draw of the sub-category + all draws not yet drawn. */
export async function getStateLotteryDraws(subCategoryId) {
    const all = await digitDrawsRepository.listFromDate([subCategoryId], '0000-00-00');
    if (!all.length)
        return null;
    const first = [...all].sort((a, b) => a.id - b.id)[0];
    const nowStamp = currentDateTime();
    const upcoming = all
        .filter((d) => `${d.draw_date} ${normalizeTime(d.draw_time)}` >= nowStamp)
        .sort((a, b) => a.draw_date.localeCompare(b.draw_date) || normalizeTime(a.draw_time).localeCompare(normalizeTime(b.draw_time)));
    return { first, upcoming };
}
//# sourceMappingURL=state-lottery.service.js.map