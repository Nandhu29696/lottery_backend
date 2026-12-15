import { Router, type Response } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { paginationQuery } from '../../common/pagination.js';
import { sendOk } from '../../common/response.js';
import { validate } from '../../common/validate.js';
import {
  adminArea,
  dateInput,
  documentRoutes,
  drawTimeQuery,
  invalidField,
  optionalIdQuery,
} from '../admin/admin-common.js';
import {
  accountsReport,
  agentHistory,
  gameWiseReport,
  commissionBalances,
  customerTickets,
  drawTimes,
  paymentsReport,
  ticketReport,
  type Game,
  type ReportFilter,
} from './accounts-reports.service.js';
import { can } from '../access/access.service.js';
import { allTickets } from './all-tickets.service.js';
import { toCsv } from './reports.service.js';
import {
  accountsCsv,
  filterLabel,
  gameWiseCsv,
  historyCsv,
  paymentsCsv,
  ticketsCsv,
  type CsvFile,
} from './report-csv.js';

/**
 * /api/v1/admin/reports — the PHP "Accounts" menu (phase A2). Filters as in PHP:
 * a draw-date range, agent (0 = customers without agent), lottery sub-category,
 * draw and customer. `format=csv` returns the rows as a CSV file.
 */

const MAX_RANGE_DAYS = 366;
const filterShape = {
  from: dateInput.openapi({ description: 'First draw date (YYYY-MM-DD)' }),
  to: dateInput.openapi({ description: 'Last draw date (YYYY-MM-DD); at most 366 days after `from`' }),
  agentId: optionalIdQuery.openapi({ description: '0 = customers without an agent ("Admin")' }),
  subCategoryId: z.coerce.number().int().positive().optional(),
  drawId: z.coerce.number().int().positive().optional(),
  userId: z.coerce.number().int().positive().optional(),
  drawTime: drawTimeQuery,
  format: z.enum(['json', 'csv']).default('json'),
};
const game = z.enum(['digits', 'kubera']);
const filterQuery = z.object(filterShape);
const ticketQuery = paginationQuery.extend(filterShape);
const ticketLineQuery = ticketQuery.extend({ status: z.enum(['won', 'lost', 'waiting']).optional() });
const groupedQuery = z.object({
  ...filterShape,
  game,
  view: z.enum(['agent', 'customer']).default('agent'),
});
const gameWiseQuery = z.object({
  ...filterShape,
  game,
  breakdown: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});
const commissionQuery = z.object({ agentId: z.coerce.number().int().positive().optional() });

function checkedFilter(query: z.infer<typeof filterQuery>): ReportFilter {
  if (query.to < query.from) throw invalidField('to', 'The end date is before the start date');
  const days = DateTime.fromISO(query.to).diff(DateTime.fromISO(query.from), 'days').days;
  if (days > MAX_RANGE_DAYS) throw invalidField('to', `At most ${MAX_RANGE_DAYS} days per report`);
  const { from, to, agentId, subCategoryId, drawId, userId, drawTime } = query;
  return { from, to, agentId, subCategoryId, drawId, userId, drawTime };
}

/** One ticket line in the ticket CSV files (owner 2026-12-08). */
const TICKET_CSV_HEADER = [
  'Source',
  'Bought by',
  'Mobile',
  'Shop code',
  'Bill',
  'Agent',
  'Agent code',
  'Draw',
  'Draw date',
  'Draw time',
  'Lottery',
  'Game',
  'Tier',
  'Position',
  'Number',
  'Tickets',
  'Price per ticket',
  'Line total',
  'Winnings',
  'Result',
  'Bought at',
];
const RESULT_TEXT = { won: 'Won', lost: 'Not won', waiting: 'Waiting' } as const;
interface TicketCsvLine {
  source: string;
  buyer: string | null;
  mobile: string | null;
  code: string | null;
  bill: string | null;
  agentName: string | null;
  agentCode: string | null;
  drawId: number;
  drawDate: string | null;
  drawTime: string | null;
  lottery: string | null;
  gameType: string | null;
  tier: string | null;
  position: string;
  number: string;
  count: number;
  unitPrice: string;
  lineTotal: string;
  winnings: string;
  result: keyof typeof RESULT_TEXT;
  at: string | null;
}
const ticketCsvRow = (r: TicketCsvLine) => [
  r.source,
  r.buyer,
  r.mobile,
  r.code,
  r.bill,
  r.agentName ?? (r.source === 'Customer' ? 'Admin (no agent)' : null),
  r.agentCode,
  r.drawId,
  r.drawDate,
  r.drawTime,
  r.lottery,
  r.gameType,
  r.tier,
  r.position,
  r.number,
  r.count,
  r.unitPrice,
  r.lineTotal,
  r.winnings,
  RESULT_TEXT[r.result],
  r.at,
];

function sendCsv(res: Response, name: string, header: string[], rows: (string | number | null)[][]) {
  sendFile(res, { fileName: `${name}.csv`, csv: toCsv(header, rows) });
}

/** A report CSV in the PHP export layout (report-csv.ts). */
function sendFile(res: Response, file: CsvFile) {
  res.status(200).type('text/csv; charset=utf-8').attachment(file.fileName).send(file.csv);
}

const drawTimesQuery = z.object({
  from: filterShape.from,
  to: filterShape.to,
  subCategoryId: filterShape.subCategoryId,
});

documentRoutes('Admin: account reports', [
  {
    method: 'get',
    path: '/api/v1/admin/reports/digit-draw-times',
    summary: 'Draw times of digit draws in a date range, with the lotteries at each time (for the Draw time filter)',
    query: drawTimesQuery,
  },
  {
    method: 'get',
    path: '/api/v1/admin/reports/kubera-draw-times',
    summary: 'Draw times of Kubera draws in a date range, with the lotteries at each time (for the Draw time filter)',
    query: drawTimesQuery,
  },
  {
    method: 'get',
    path: '/api/v1/admin/reports/digit-ticket-lines',
    summary:
      'Every digit ticket bought by customers, newest first, with who bought it: the customer (name, mobile) and the agent of the customer',
    query: ticketLineQuery,
  },
  {
    method: 'get',
    path: '/api/v1/admin/reports/kubera-ticket-lines',
    summary:
      'Every Kubera ticket bought by customers, newest first, with who bought it: the customer (name, mobile) and the agent of the customer',
    query: ticketLineQuery,
  },
  {
    method: 'get',
    path: '/api/v1/admin/reports/digit-all-tickets',
    summary:
      'Every digit ticket, customers and shops together, newest first; each row says where it came from (customer and their agent, or shop and its agent). Shop rows only for staff who may see shops. status filters by result; format=csv downloads every row',
    query: ticketLineQuery,
  },
  {
    method: 'get',
    path: '/api/v1/admin/reports/kubera-all-tickets',
    summary:
      'Every Kubera ticket, customers and shops together, newest first; each row says where it came from. Shop rows only for staff who may see shops. status filters by result; format=csv downloads every row',
    query: ticketLineQuery,
  },
  {
    method: 'get',
    path: '/api/v1/admin/reports/digit-tickets',
    summary:
      'Digit tickets sold per draw, position, number and 3D/4D tier, with totals (PHP Accounts → Digits Tickets)',
    query: ticketQuery,
  },
  {
    method: 'get',
    path: '/api/v1/admin/reports/kubera-tickets',
    summary: 'Kubera tickets sold per draw, position and number, with totals (PHP Accounts → Kubera Tickets)',
    query: ticketQuery,
  },
  {
    method: 'get',
    path: '/api/v1/admin/reports/digit-history',
    summary: 'Digit sales and winnings per agent (PHP Accounts → Digits History)',
    query: filterQuery,
  },
  {
    method: 'get',
    path: '/api/v1/admin/reports/kubera-history',
    summary: 'Kubera sales and winnings per agent (PHP Accounts → Kubera History)',
    query: filterQuery,
  },
  {
    method: 'get',
    path: '/api/v1/admin/reports/payments',
    summary: 'Sales, winnings and balance per agent or customer, with sales of all games (PHP Accounts → Payments)',
    query: groupedQuery,
  },
  {
    method: 'get',
    path: '/api/v1/admin/reports/accounts',
    summary:
      'Sales, winnings and balance per agent or customer, broken down by type/tier or position (PHP Accounts → Accounts)',
    query: groupedQuery,
  },
  {
    method: 'get',
    path: '/api/v1/admin/reports/game-wise',
    summary:
      'Sales, winnings and balance per lottery and draw time; breakdown=true adds type/tier or position (PHP game-wise views)',
    query: gameWiseQuery,
  },
  {
    method: 'get',
    path: '/api/v1/admin/commission-earned',
    summary:
      'Commission balance and total sales per agent (commission_earned running totals; PHP Agent Management → Commission Earned)',
    query: commissionQuery,
  },
]);

export const accountsReportsRouter = Router();
accountsReportsRouter.use(['/admin/reports', '/admin/commission-earned'], ...adminArea);

for (const kind of ['digits', 'kubera'] as const) {
  const name = kind === 'digits' ? 'digit' : 'kubera';
  // owner 2026-12-13: the choices of the Draw time filter
  accountsReportsRouter.get(`/admin/reports/${name}-draw-times`, async (req, res) => {
    const q = validate(drawTimesQuery, req.query);
    if (q.to < q.from) throw invalidField('to', 'The end date is before the start date');
    sendOk(res, await drawTimes(kind, q));
  });
  accountsReportsRouter.get(`/admin/reports/${name}-tickets`, async (req, res) => {
    const query = validate(ticketQuery, req.query);
    const filter = checkedFilter(query);
    if (query.format === 'csv') {
      const { rows } = await ticketReport(kind, filter, null);
      return sendFile(res, ticketsCsv(kind, await filterLabel(filter), filter, rows));
    }
    const { rows, totals, meta } = await ticketReport(kind, filter, query);
    sendOk(res, { rows, totals }, meta);
  });

  // owner 2026-12-08: each ticket with who it belongs to (customer and the customer's agent)
  accountsReportsRouter.get(`/admin/reports/${name}-ticket-lines`, async (req, res) => {
    const query = validate(ticketLineQuery, req.query);
    const filter = checkedFilter(query);
    if (query.format === 'csv') {
      const { rows } = await customerTickets(kind, filter, null, query.status);
      return sendCsv(
        res,
        `${name}_customer_tickets_${filter.from}_${filter.to}`,
        TICKET_CSV_HEADER,
        rows.map((r) =>
          ticketCsvRow({
            source: 'Customer',
            buyer: r.customerName,
            mobile: r.customerMobile,
            code: null,
            bill: null,
            agentName: r.agentName,
            agentCode: r.agentCode,
            drawId: r.drawId,
            drawDate: r.drawDate,
            drawTime: r.drawTime,
            lottery: r.category,
            gameType: r.gameType,
            tier: (r as { tierName?: string | null }).tierName ?? null,
            position: r.position,
            number: r.number,
            count: r.count,
            unitPrice: r.unitPrice,
            lineTotal: r.lineTotal,
            winnings: r.winnings,
            result: r.status,
            at: r.boughtAt,
          }),
        ),
      );
    }
    const { rows, totals, meta } = await customerTickets(kind, filter, query, query.status);
    sendOk(res, { rows, totals }, meta);
  });

  // owner 2026-12-08: customers and shops in one list
  accountsReportsRouter.get(`/admin/reports/${name}-all-tickets`, async (req, res) => {
    const query = validate(ticketLineQuery, req.query);
    const filter = checkedFilter(query);
    const withShops = can(req.access, 'shops.view') || can(req.access, 'reports.finance');
    if (query.format === 'csv') {
      const { rows } = await allTickets(kind, filter, null, withShops, query.status);
      return sendCsv(
        res,
        `${name}_all_tickets_${filter.from}_${filter.to}`,
        TICKET_CSV_HEADER,
        rows.map((r) =>
          ticketCsvRow({
            source: r.source === 'shop' ? 'Shop' : 'Customer',
            buyer: r.buyerName,
            mobile: r.buyerMobile,
            code: r.shopCode,
            bill: r.billNo,
            agentName: r.agentName,
            agentCode: r.agentCode,
            drawId: r.drawId,
            drawDate: r.drawDate,
            drawTime: r.drawTime,
            lottery: r.lottery,
            gameType: r.gameType,
            tier: r.tierName,
            position: r.position,
            number: r.number,
            count: r.count,
            unitPrice: r.unitPrice,
            lineTotal: r.lineTotal,
            winnings: r.winnings,
            result: r.result,
            at: r.boughtAt,
          }),
        ),
      );
    }
    const { rows, totals, parts, meta } = await allTickets(kind, filter, query, withShops, query.status);
    sendOk(res, { rows, totals, parts }, meta);
  });

  accountsReportsRouter.get(`/admin/reports/${name}-history`, async (req, res) => {
    const query = validate(filterQuery, req.query);
    const filter = checkedFilter(query);
    const report = await agentHistory(kind, filter);
    if (query.format === 'csv') {
      return sendFile(res, historyCsv(kind, await filterLabel(filter), filter, report.rows));
    }
    sendOk(res, report);
  });
}

accountsReportsRouter.get('/admin/reports/payments', async (req, res) => {
  const query = validate(groupedQuery, req.query);
  const filter = checkedFilter(query);
  const report = await paymentsReport(query.game as Game, filter, query.view);
  if (query.format === 'csv') {
    return sendFile(res, paymentsCsv(await filterLabel(filter), filter, report.rows));
  }
  sendOk(res, report);
});

accountsReportsRouter.get('/admin/reports/accounts', async (req, res) => {
  const query = validate(groupedQuery, req.query);
  const filter = checkedFilter(query);
  const report = await accountsReport(query.game as Game, filter, query.view);
  if (query.format === 'csv') {
    return sendFile(res, accountsCsv(query.game as Game, query.view, filter, report.rows));
  }
  sendOk(res, report);
});

accountsReportsRouter.get('/admin/reports/game-wise', async (req, res) => {
  const query = validate(gameWiseQuery, req.query);
  const filter = checkedFilter(query);
  const report = await gameWiseReport(query.game as Game, filter, query.breakdown);
  if (query.format === 'csv') {
    return sendFile(
      res,
      gameWiseCsv(query.game as Game, await filterLabel(filter), filter, report.rows, query.breakdown),
    );
  }
  sendOk(res, report);
});

accountsReportsRouter.get('/admin/commission-earned', async (req, res) => {
  const { agentId } = validate(commissionQuery, req.query);
  sendOk(res, await commissionBalances(agentId));
});
