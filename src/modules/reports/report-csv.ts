import { legacyMoney } from '../../common/money.js';
import { db } from '../../db/knex.js';
import type { Game, ReportFilter } from './accounts-reports.service.js';
import { toCsv } from './reports.service.js';

/**
 * Owner 2026-12-14: the report CSV files follow the PHP "Accounts" exports
 * (DataTables "Export Excel" in shop_tickets, shop_kubera_tickets, shop_digit_history,
 * shop_kubera_history, shop_payments, shop_accounts, game_wise_report and
 * game_wise_accounts):
 *
 * - line 1 is the PHP export title (e.g. "Digits_Tickets_All_2026-12-01 to 2026-12-14"),
 *   which is also the file name; line 2 the PHP column headings; then the rows;
 * - an "S. No" column first; dates as DD-MM-YYYY and times as hh:mm AM/PM (PHP
 *   DATE_FORMAT %d-%m-%Y / %h:%i %p);
 * - Accounts and game-wise (with breakdown) list each group, its parts, a TOTAL line,
 *   a blank line, and a GRAND TOTAL line at the end, as PHP customizeData did.
 *
 * The bidding files of the results screens follow PHP download_bidding_csv and
 * download_kubera_bidding_csv (bidding_<lottery>_<date>_<time>.csv).
 *
 * Amounts are plain numbers with two decimals (PHP's screen showed 1,23,456.00; the
 * thousands separators are left out so spreadsheets read the cells as numbers). The
 * PHP expand-arrow and "Action" button columns are left out: they were empty or held
 * only the button text.
 */

type Cell = string | number | null;

export interface CsvFile {
  fileName: string;
  csv: string;
}

const file = (title: string, header: string[], rows: Cell[][]): CsvFile => ({
  fileName: `${title.replace(/[\\/:*?"<>|\r\n]+/g, '_')}.csv`,
  csv: toCsv([title], [header, ...rows]),
});

/** YYYY-MM-DD → DD-MM-YYYY (PHP DATE_FORMAT '%d-%m-%Y'). */
export function phpDate(value: string | null | undefined): string {
  if (!value) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : value;
}

/** HH:MM[:SS] → hh:mm AM/PM (PHP DATE_FORMAT '%h:%i %p'). */
export function phpTime(value: string | null | undefined): string {
  if (!value) return '';
  const m = /^(\d{1,2}):(\d{2})/.exec(value);
  if (!m) return value;
  const hour = Number(m[1]);
  return `${String(hour % 12 || 12).padStart(2, '0')}:${m[2]} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** The agent / customer chosen in the filter, as PHP put it in the title ("All" when none). */
export async function filterLabel(filter: Pick<ReportFilter, 'agentId' | 'userId'>): Promise<string> {
  if (filter.userId) {
    const user = (await db('users').where('id', filter.userId).first('user_name')) as
      { user_name: string | null } | undefined;
    return user?.user_name?.trim() || `Customer ${filter.userId}`;
  }
  if (filter.agentId === 0) return 'Admin';
  if (filter.agentId) {
    const agent = (await db('agents').where('id', filter.agentId).first('name')) as { name: string | null } | undefined;
    return agent?.name?.trim() || `Agent ${filter.agentId}`;
  }
  return 'All';
}

interface Figures {
  count: number;
  sales: string;
  winnings: string;
  balance: string;
}
const figures = (f: Figures): Cell[] => [f.count, f.sales, f.winnings, f.balance];

function sum(rows: Figures[]) {
  let count = 0;
  let sales = legacyMoney(0);
  let winnings = legacyMoney(0);
  for (const r of rows) {
    count += r.count;
    sales = sales.plus(legacyMoney(r.sales));
    winnings = winnings.plus(legacyMoney(r.winnings));
  }
  return { count, sales: sales.toFixed(2), winnings: winnings.toFixed(2), balance: sales.minus(winnings).toFixed(2) };
}

/** A breakdown part of the accounts / game-wise reports (typed loosely by the services). */
type RawPart = Record<string, unknown>;
interface Part extends Figures {
  gameType?: string;
  tierName?: string | null;
  position?: string;
}
const parts = (list: RawPart[] | undefined) => (list ?? []) as unknown as Part[];
/** Name of a breakdown part: the game type and 3D / 4D tier (or 1D / 2D), or the Kubera position. */
const partCells = (game: Game, p: Part): Cell[] =>
  game === 'digits' ? [p.gameType ?? '', p.tierName ?? p.gameType ?? ''] : ['Kubera', p.position ?? ''];

// ---------------------------------------------------------------- Tickets

interface TicketRow extends Figures {
  drawId: number;
  category: string | null;
  drawDate: string | null;
  drawTime: string | null;
  startTime: string | null;
  endTime: string | null;
  position: string;
  number: string;
  gameType?: string;
  tierName?: string | null;
}

/** PHP shop_tickets / shop_kubera_tickets ("Digits_Tickets_…" / "Kubera_Tickets_…"). */
export function ticketsCsv(game: Game, label: string, filter: ReportFilter, rows: TicketRow[]): CsvFile {
  const digits = game === 'digits';
  return file(
    `${digits ? 'Digits' : 'Kubera'}_Tickets_${label}_${filter.from} to ${filter.to}`,
    [
      'S. No',
      'Sub Category',
      'Draw Date',
      'Game ID',
      'Start Time',
      'End Time',
      'Draw Time',
      'Selected Position',
      ...(digits ? ['Type Name'] : []),
      'Number',
      'Count',
      'Price',
      'Amount',
      'Winning Amount',
    ],
    rows.map((r, i) => [
      i + 1,
      r.category,
      phpDate(r.drawDate),
      r.drawId,
      phpTime(r.startTime),
      phpTime(r.endTime),
      phpTime(r.drawTime),
      r.position,
      // PHP: 1D / 2D, or the 3D / 4D type name
      ...(digits ? [r.tierName ?? r.gameType ?? ''] : []),
      r.number,
      r.count,
      // PHP: amount / count, "-" when nothing was counted
      r.count ? legacyMoney(r.sales).div(r.count).toFixed(2) : '-',
      r.sales,
      r.winnings,
    ]),
  );
}

// ---------------------------------------------------------------- History

/** PHP shop_digit_history / shop_kubera_history ("Digit_History_…" / "Kubera_History_…"). */
export function historyCsv(
  game: Game,
  label: string,
  filter: ReportFilter,
  rows: (Figures & { agentName: string })[],
): CsvFile {
  return file(
    `${game === 'digits' ? 'Digit' : 'Kubera'}_History_${label}_${filter.from} to ${filter.to}`,
    ['S. No', 'Agent Name', 'Total Count', 'Total Sales Amount', 'Total Winning Amount'],
    rows.map((r, i) => [i + 1, r.agentName, r.count, r.sales, r.winnings]),
  );
}

// ---------------------------------------------------------------- Payments and accounts

interface GroupRow extends Figures {
  agentName?: string | null;
  customerName?: string | null;
  userId?: number;
}
/** Per customer the row names the customer (its agentName is the customer's agent); per agent, the agent. */
const groupName = (r: GroupRow) =>
  r.userId !== undefined ? (r.customerName ?? `Customer ${r.userId}`) : (r.agentName ?? '');

/** PHP shop_payments ("Payments_<agent or user>_<from>_to_<to>"); Total Sales = sales of all games. */
export function paymentsCsv(
  label: string,
  filter: ReportFilter,
  rows: (GroupRow & { allGamesSales: string })[],
): CsvFile {
  return file(
    `Payments_${label}_${filter.from}_to_${filter.to}`,
    ['S. No', 'Agent/User Name', 'Total Sales', 'Count', 'Sales Amount', 'Winning Amount', 'Balance'],
    rows.map((r, i) => [i + 1, groupName(r), r.allGamesSales, r.count, r.sales, r.winnings, r.balance]),
  );
}

/** PHP shop_accounts ("Accounts_<from>_to_<to>"): each group, its parts, TOTAL, blank, GRAND TOTAL. */
export function accountsCsv(
  game: Game,
  view: 'agent' | 'customer',
  filter: ReportFilter,
  rows: (GroupRow & { breakdown: RawPart[] })[],
): CsvFile {
  const body: Cell[][] = [];
  rows.forEach((r, i) => {
    body.push([i + 1, groupName(r), '', ...figures(r)]);
    const list = parts(r.breakdown);
    if (list.length) {
      for (const p of list) body.push(['', ...partCells(game, p), ...figures(p)]);
      body.push(['', 'TOTAL', '', ...figures(sum(list))]);
    }
    body.push([]);
  });
  body.push(['', 'GRAND TOTAL', '', ...figures(sum(rows))]);
  return file(
    `Accounts_${filter.from}_to_${filter.to}`,
    [
      'S. No',
      view === 'customer' ? 'User Name' : 'Agent Name',
      'Type Name',
      'Count',
      'Sales Amount',
      'Winning Amount',
      'Balance',
    ],
    body,
  );
}

// ---------------------------------------------------------------- Bidding (results screens)

/** The lottery name of a draw (ticket_category.sub_category). */
export async function lotteryName(subCategoryId: number | string): Promise<string> {
  const row = (await db('ticket_category').where('id', subCategoryId).first('sub_category')) as
    { sub_category: string | null } | undefined;
  return row?.sub_category?.trim() || 'Unknown_Subcategory';
}

const biddingFileName = (lottery: string, drawDate: string, drawTime: string) =>
  `bidding_${lottery.toLowerCase().replace(/ /g, '_')}_${drawDate}_${drawTime.replace(/:/g, '-')}.csv`;

/** PHP put a tab before dates, numbers and counts so Excel keeps them as typed ("05" stays "05"). */
const tab = (value: string | number) => `\t${value}`;
const byNumber = (a: string, b: string) => Number(a) - Number(b) || a.localeCompare(b);

interface DigitBiddingLine {
  number: string;
  position: string;
  typeId: number | null;
  typeName: string | null;
  count: number;
}

/**
 * PHP download_bidding_csv: the lottery, draw date and time, then one board per 1D position
 * (A, B, C) and 2D position (AB, BC, AC) that has tickets, and one per 3D / 4D type, each
 * "Number, Count". Customer and shop tickets are counted together (as on the screen).
 */
export function digitBiddingCsv(
  lottery: string,
  draw: { drawDate: string; drawTime: string },
  lines: DigitBiddingLine[],
): CsvFile {
  const out: Cell[][] = [['Draw Date', tab(draw.drawDate)], ['Draw Time', phpTime(draw.drawTime)], []];
  const board = (title: string, heading: string, rows: Map<string, number>) => {
    if (!rows.size) return;
    out.push([title], ['Number', heading]);
    for (const n of [...rows.keys()].sort(byNumber)) out.push([tab(n), tab(rows.get(n)!)]);
    out.push([]);
  };
  const add = (map: Map<string, number>, number: string, count: number) =>
    map.set(number, (map.get(number) ?? 0) + count);

  for (const [len, positions] of [
    [1, ['A', 'B', 'C']],
    [2, ['AB', 'BC', 'AC']],
  ] as const) {
    for (const pos of positions) {
      const rows = new Map<string, number>();
      for (const l of lines) if (l.number.length === len && l.position === pos) add(rows, l.number, l.count);
      board(`${len}D - ${pos} Board`, 'Count', rows);
    }
  }
  for (const [len, game, positions] of [
    [3, '3D', 'ABC'],
    [4, '4D', 'ABCD'],
  ] as const) {
    const tiers = new Map<number, { name: string; rows: Map<string, number> }>();
    for (const l of lines) {
      if (l.number.length !== len) continue;
      const key = l.typeId ?? 0;
      const tier = tiers.get(key) ?? { name: l.typeName ?? 'UNKNOWN', rows: new Map() };
      add(tier.rows, l.number, l.count);
      tiers.set(key, tier);
    }
    for (const tier of tiers.values()) board(`${game} - ${tier.name} (${positions})`, `${positions}-Count`, tier.rows);
  }
  return {
    fileName: biddingFileName(lottery, draw.drawDate, draw.drawTime),
    csv: toCsv(['Subcategory', lottery], out as (string | number | null)[][]),
  };
}

/** PHP download_kubera_bidding_csv: the lottery, draw date and time, then S.No, Number, Selected Position, Count. */
export function kuberaBiddingCsv(
  lottery: string,
  draw: { drawDate: string; drawTime: string },
  lines: { number: string; position: string; count: number }[],
): CsvFile {
  const sorted = [...lines].sort((a, b) => byNumber(a.number, b.number) || a.position.localeCompare(b.position));
  return {
    fileName: biddingFileName(lottery, draw.drawDate, draw.drawTime),
    csv: toCsv(
      ['Subcategory', lottery],
      [
        ['Draw Date', draw.drawDate],
        ['Draw Time', phpTime(draw.drawTime)],
        [],
        ['Kubera'],
        ['S.No', 'Number', 'Selected Position', 'Count'],
        ...sorted.map((l, i) => [i + 1, l.number, l.position, l.count]),
      ],
    ),
  };
}

// ---------------------------------------------------------------- Game-wise

interface GameWiseRow extends Figures {
  category: string | null;
  drawTime: string | null;
  breakdown?: RawPart[];
}

/**
 * PHP game_wise_report ("Game_wise_report_…": one line per lottery and draw time) and,
 * with the breakdown, game_wise_accounts ("Game_wise_accounts_…": each line followed by
 * its Game Type / Type Name parts, TOTAL, blank, and GRAND TOTAL at the end).
 */
export function gameWiseCsv(
  game: Game,
  label: string,
  filter: ReportFilter,
  rows: GameWiseRow[],
  breakdown: boolean,
): CsvFile {
  const header = ['S. No', 'Sub Category', 'Draw Time', 'Count', 'Sales Amount', 'Winning Amount', 'Balance'];
  if (!breakdown) {
    return file(
      `Game_wise_report_${label}_${filter.from}_to_${filter.to}`,
      header,
      rows.map((r, i) => [i + 1, r.category, phpTime(r.drawTime), ...figures(r)]),
    );
  }
  const body: Cell[][] = [];
  rows.forEach((r, i) => {
    body.push([i + 1, r.category, phpTime(r.drawTime), ...figures(r)]);
    const list = parts(r.breakdown);
    if (list.length) {
      body.push(['', 'Game Type', 'Type Name', 'Count', 'Sales Amount', 'Winning Amount', 'Balance']);
      for (const p of list) body.push(['', ...partCells(game, p), ...figures(p)]);
      body.push(['', 'TOTAL', '', ...figures(sum(list))]);
    }
    body.push([]);
  });
  body.push(['', 'GRAND TOTAL', '', ...figures(sum(rows))]);
  return file(`Game_wise_accounts_${label}_${filter.from}_to_${filter.to}`, header, body);
}
