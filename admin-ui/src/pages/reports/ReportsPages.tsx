import { DownloadOutlined } from '@ant-design/icons';
import { App, Button, Card, DatePicker, InputNumber, Segmented, Select, Space, Tag, type TableColumnsType } from 'antd';
import { Table } from '../../components/ExcelTable';
import dayjs, { type Dayjs } from 'dayjs';
import { useState, type ReactNode } from 'react';
import { download } from '../../api/client';
import { useApi } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { BrandSelect, fromDate, PageHeader } from '../../components/common';
import { ErrorAlert } from '../../components/ErrorAlert';
import { clientPaging, useServerPaging } from '../../components/paging';
import { messageOf } from '../../lib/errors';
import { count, date, money, time, todayRange } from '../../lib/format';

/**
 * The PHP "Accounts" menu (phase A2 API): tickets, history, payments, accounts
 * and game-wise reports for digits and Kubera, with the PHP filters and CSV.
 */

type Game = 'digits' | 'kubera';
interface Figures {
  count: number;
  sales: string;
  winnings: string;
  balance: string;
}
interface Filters {
  game: Game;
  range: [Dayjs, Dayjs];
  agentId?: number;
  subCategoryId?: number;
  userId?: number | null;
  /** owner 2026-12-13: Reports → Tickets only: the draws at this time (HH:MM:SS) */
  drawTime?: string;
}

/** Every report opens on today, India time (owner 2026-12-14); the range stays editable. */
function useFilters() {
  return useState<Filters>({ game: 'digits', range: todayRange() });
}

const toQuery = (f: Filters) => ({
  from: fromDate(f.range[0]),
  to: fromDate(f.range[1]),
  agentId: f.agentId,
  subCategoryId: f.subCategoryId,
  userId: f.userId ?? undefined,
  drawTime: f.drawTime,
});

/** One filter row for every report (game, draw dates ≤ 366 days, agent, lottery, customer). */
function FilterBar({ value, onChange, extra }: { value: Filters; onChange: (f: Filters) => void; extra?: ReactNode }) {
  const { identity } = useAuth();
  const agents = useApi<{ id: number; name: string }[]>(
    can(identity, ['agents.view']) ? '/admin/agents' : null,
    undefined,
    {
      staleTime: 60_000,
    },
  );
  return (
    <Space wrap style={{ marginBottom: 16 }}>
      <Segmented
        value={value.game}
        onChange={(g) => onChange({ ...value, game: g as Game, subCategoryId: undefined, drawTime: undefined })}
        options={[
          { label: 'Digit games', value: 'digits' },
          { label: 'Kubera', value: 'kubera' },
        ]}
      />
      <DatePicker.RangePicker
        value={value.range}
        format="DD-MM-YYYY"
        allowClear={false}
        disabledDate={(d) => d.isAfter(dayjs().add(1, 'year'))}
        onChange={(v) => v && v[0] && v[1] && onChange({ ...value, range: [v[0], v[1]] })}
        presets={[
          { label: 'Today', value: [dayjs(), dayjs()] },
          { label: 'Last 7 days', value: [dayjs().subtract(6, 'day'), dayjs()] },
          { label: 'Last 30 days', value: [dayjs().subtract(29, 'day'), dayjs()] },
          { label: 'Last 90 days', value: [dayjs().subtract(89, 'day'), dayjs()] },
          { label: 'Last 365 days', value: [dayjs().subtract(364, 'day'), dayjs()] },
        ]}
      />
      <Select
        allowClear
        placeholder="Any agent"
        value={value.agentId}
        onChange={(agentId) => onChange({ ...value, agentId })}
        style={{ width: 190 }}
        options={[
          { value: 0, label: 'No agent (Admin)' },
          ...(agents.data?.data ?? []).map((a) => ({ value: a.id, label: a.name })),
        ]}
      />
      <BrandSelect
        kind={value.game}
        allowClear
        placeholder="Any lottery"
        value={value.subCategoryId}
        onChange={(subCategoryId) => onChange({ ...value, subCategoryId })}
        style={{ width: 190 }}
      />
      <InputNumber<number>
        placeholder="Customer id"
        min={1}
        value={value.userId ?? null}
        onChange={(userId) => onChange({ ...value, userId })}
        style={{ width: 130 }}
      />
      {extra}
    </Space>
  );
}

/** Totals strip above a report table. */
function Totals({ totals, label = 'Tickets' }: { totals?: Figures; label?: string }) {
  if (!totals) return null;
  const negative = totals.balance.startsWith('-');
  return (
    <div className="result-stats" style={{ marginBottom: 16 }}>
      <div>
        <span>{label}</span>
        <b>{count(totals.count)}</b>
      </div>
      <div>
        <span>Sales</span>
        <b>{money(totals.sales)}</b>
      </div>
      <div>
        <span>Winnings</span>
        <b>{money(totals.winnings)}</b>
      </div>
      <div>
        <span>Balance (sales − winnings)</span>
        <b style={{ color: negative ? '#a12626' : undefined }}>{money(totals.balance)}</b>
      </div>
    </div>
  );
}

function CsvButton({ path, query, name }: { path: string; query: Record<string, unknown>; name: string }) {
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      icon={<DownloadOutlined />}
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await download(
            path,
            { ...(query as Record<string, string | number | undefined>), format: 'csv' },
            `${name}.csv`,
          );
        } catch (e) {
          message.error(messageOf(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      CSV
    </Button>
  );
}

const figureColumns = <T extends Figures>(): TableColumnsType<T> => [
  {
    title: 'Tickets',
    dataIndex: 'count',
    align: 'right',
    render: (n: number) => <span className="tabular">{count(n)}</span>,
  },
  {
    title: 'Sales',
    dataIndex: 'sales',
    align: 'right',
    render: (v: string) => <span className="tabular">{money(v)}</span>,
  },
  {
    title: 'Winnings',
    dataIndex: 'winnings',
    align: 'right',
    render: (v: string) => <span className="tabular">{money(v)}</span>,
  },
  {
    title: 'Balance',
    dataIndex: 'balance',
    align: 'right',
    render: (v: string) => (
      <b className="tabular" style={{ color: v.startsWith('-') ? '#a12626' : undefined }}>
        {money(v)}
      </b>
    ),
  },
];

// ------------------------------------------------------------------ tickets

interface TicketRow extends Figures {
  drawId: number;
  category: string | null;
  drawDate: string;
  drawTime: string;
  position: string;
  number: string;
  gameType?: string;
  tierName?: string | null;
}

interface CustomerTicket {
  id: number;
  customerName: string | null;
  customerMobile: string | null;
  agentName: string | null;
  agentCode: string | null;
  drawId: number;
  drawDate: string;
  drawTime: string;
  category: string | null;
  position: string;
  number: string;
  gameType: string | null;
  tierName?: string | null;
  count: number;
  amount: string;
  unitPrice?: string;
  lineTotal?: string;
  winnings: string;
  status: 'won' | 'lost' | 'waiting';
  boughtAt: string;
}
interface ShopTicket {
  id: number;
  billNo: string;
  shopName: string;
  shopCode: string;
  shopMobile: string;
  drawId: number;
  drawDate: string;
  drawTime: string;
  lottery: string | null;
  gameType: string;
  position: string;
  number: string;
  count: number;
  amount: string;
  winnings: string;
  result: 'won' | 'not_won' | 'waiting';
  soldAt: string;
}

interface AllTicket {
  key: string;
  source: 'customer' | 'shop';
  id: number;
  buyerName: string | null;
  buyerMobile: string | null;
  customerId: number | null;
  shopCode: string | null;
  billNo: string | null;
  agentName: string | null;
  agentCode: string | null;
  drawId: number;
  drawDate: string;
  drawTime: string;
  lottery: string | null;
  gameType: string | null;
  tierName: string | null;
  position: string;
  number: string;
  count: number;
  amount: string;
  unitPrice?: string;
  lineTotal?: string;
  winnings: string;
  result: 'won' | 'lost' | 'waiting';
  boughtAt: string | null;
}
interface AllTicketsReport {
  rows: AllTicket[];
  totals: Figures;
  parts: { customers: number; shops: number; shopsIncluded: boolean };
}

const RESULT_TAG = {
  won: <Tag color="success">Won</Tag>,
  lost: <Tag>Not won</Tag>,
  not_won: <Tag>Not won</Tag>,
  waiting: <Tag color="processing">Waiting</Tag>,
};

/**
 * Owner 2026-12-08: each ticket with who it belongs to, kept compact so the
 * table fits the screen. The first column says where the ticket came from:
 * a customer of an agent, a customer with no agent (admin), or a shop.
 */
type ResultFilter = 'won' | 'lost' | 'waiting' | undefined;
type TicketView = 'all' | 'customers' | 'shops';
const gameName = (f: Filters) => (f.game === 'digits' ? 'digit' : 'kubera');
/** The list, its filters and its CSV download for one "each ticket" view. */
function ticketSource(view: TicketView, f: Filters, status: ResultFilter) {
  if (view === 'shops') {
    return {
      path: '/admin/shop-reports/tickets',
      query: {
        from: fromDate(f.range[0]),
        to: fromDate(f.range[1]),
        subCategoryId: f.subCategoryId,
        drawTime: f.drawTime,
        game: f.game,
        status,
      },
    };
  }
  return {
    path: `/admin/reports/${gameName(f)}-${view === 'all' ? 'all-tickets' : 'ticket-lines'}`,
    query: { ...toQuery(f), status },
  };
}

function EachTicketTable({ f, buyer, status }: { f: Filters; buyer: TicketView; status: ResultFilter }) {
  const { page, limit, pagination } = useServerPaging();
  const source = ticketSource(buyer, f, status);
  const customers = useApi<{ rows: CustomerTicket[]; totals: Figures }>(
    buyer === 'customers' ? source.path : null,
    { ...source.query, page, limit },
    { placeholderData: (p) => p },
  );
  const all = useApi<AllTicketsReport>(
    buyer === 'all' ? source.path : null,
    { ...source.query, page, limit },
    { placeholderData: (p) => p },
  );
  const shops = useApi<ShopTicket[]>(
    buyer === 'shops' ? source.path : null,
    { ...source.query, page, limit },
    { placeholderData: (p) => p },
  );

  const drawCell = (r: { drawDate: string; drawTime: string; drawId: number }, lottery: string | null) => (
    <Cell
      top={
        <>
          <b>{lottery ?? '—'}</b>
          <span className="muted">#{r.drawId}</span>
        </>
      }
      bottom={`${date(r.drawDate)} · ${time(r.drawTime)}`}
    />
  );
  const ticketCell = (g: string | null, tier: string | null | undefined, position: string, n: string) => (
    <Cell
      top={
        <span className="nowrap">
          {g ? <Tag style={{ marginInlineEnd: 6 }}>{g}</Tag> : null}
          <span className="mono-number">{n}</span>
        </span>
      }
      bottom={[position, tier].filter(Boolean).join(' · ')}
    />
  );
  // owner 2026-12-08: show what the line cost (tickets × price), with the price of one ticket under it.
  // Shop ticket rows carry only `amount`, which is already the line total.
  const amountCell = (r: { count: number; amount: string; lineTotal?: string; unitPrice?: string }) => {
    const total = r.lineTotal ?? r.amount;
    const unit = r.unitPrice ?? (r.count > 0 ? (Number(r.amount) / r.count).toFixed(2) : r.amount);
    return (
      <Cell
        top={<b className="tabular">{money(total)}</b>}
        bottom={`${count(r.count)} ticket${r.count === 1 ? '' : 's'} × ${money(unit)}`}
      />
    );
  };
  const resultCell = (s: keyof typeof RESULT_TAG, winnings: string) => (
    <Cell top={RESULT_TAG[s]} bottom={s === 'won' ? <b className="tabular good-text">{money(winnings)}</b> : null} />
  );
  const whenCell = (v: string | null) =>
    v ? <Cell top={date(v.slice(0, 10))} bottom={time(v.slice(11, 19))} /> : <span className="muted">—</span>;

  const throughCell = (agentName: string | null, agentCode: string | null, none: string) =>
    agentName ? (
      <Cell
        top={
          <>
            <Tag color="gold">Agent</Tag>
            <Name text={agentName} />
          </>
        }
        bottom={agentCode ? `Code ${agentCode}` : null}
      />
    ) : (
      <Cell top={<Tag>{none === 'No agent' ? 'Admin' : 'No agent'}</Tag>} bottom={none === 'No agent' ? none : null} />
    );

  if (buyer === 'all') {
    const parts = all.data?.data.parts;
    return (
      <>
        {all.error ? <ErrorAlert error={all.error} /> : <Totals totals={all.data?.data.totals} />}
        {parts ? (
          <div className="muted" style={{ margin: '-4px 0 10px', fontSize: 13 }}>
            {count(parts.customers)} customer ticket lines
            {parts.shopsIncluded
              ? ` · ${count(parts.shops)} shop ticket lines`
              : ' · shop tickets are not part of this list (customer filter, or no access to shops)'}
          </div>
        ) : null}
        <Table<AllTicket>
          size="small"
          className="compact-table"
          rowKey="key"
          loading={all.isFetching}
          excel={{ source: { path: source.path, query: source.query, select: 'rows' } }}
          dataSource={all.data?.data.rows ?? []}
          scroll={{ x: 'max-content' }}
          locale={{ emptyText: 'No tickets for these filters' }}
          pagination={pagination(all.data?.meta?.total ?? 0)}
          columns={[
            {
              title: 'Bought by',
              render: (_, r) => (
                <Cell
                  top={
                    <>
                      {r.source === 'shop' ? <Tag color="purple">Shop</Tag> : <Tag color="blue">Customer</Tag>}
                      <Name text={r.buyerName ?? '—'} />
                    </>
                  }
                  bottom={
                    r.source === 'shop'
                      ? `${r.shopCode ?? ''} · ${r.buyerMobile ?? ''} · Bill ${r.billNo ?? ''}`
                      : (r.buyerMobile ?? '')
                  }
                />
              ),
            },
            {
              title: 'Through',
              render: (_, r) => throughCell(r.agentName, r.agentCode, r.source === 'shop' ? 'shop' : 'No agent'),
            },
            { title: 'Draw', render: (_, r) => drawCell(r, r.lottery) },
            { title: 'Ticket', render: (_, r) => ticketCell(r.gameType, r.tierName, r.position, r.number) },
            { title: 'Line total', align: 'right', render: (_, r) => amountCell(r) },
            { title: 'Result', render: (_, r) => resultCell(r.result, r.winnings) },
            { title: 'Bought', render: (_, r) => whenCell(r.boughtAt) },
          ]}
        />
      </>
    );
  }

  if (buyer === 'shops') {
    return (
      <>
        {shops.error ? <ErrorAlert error={shops.error} /> : null}
        <Table<ShopTicket>
          size="small"
          className="compact-table"
          rowKey="id"
          loading={shops.isFetching}
          excel={{ source: { path: source.path, query: source.query } }}
          dataSource={shops.data?.data ?? []}
          scroll={{ x: 'max-content' }}
          locale={{ emptyText: 'No shop tickets for these filters' }}
          pagination={pagination(shops.data?.meta?.total ?? 0)}
          columns={[
            {
              title: 'Bought by',
              render: (_, r) => (
                <Cell
                  top={
                    <>
                      <Tag color="purple">Shop</Tag>
                      <Name text={r.shopName} />
                    </>
                  }
                  bottom={`${r.shopCode} · ${r.shopMobile} · Bill ${r.billNo}`}
                />
              ),
            },
            { title: 'Draw', render: (_, r) => drawCell(r, r.lottery) },
            { title: 'Ticket', render: (_, r) => ticketCell(r.gameType, null, r.position, r.number) },
            { title: 'Line total', align: 'right', render: (_, r) => amountCell(r) },
            { title: 'Result', render: (_, r) => resultCell(r.result, r.winnings) },
            { title: 'Sold', render: (_, r) => whenCell(r.soldAt) },
          ]}
        />
      </>
    );
  }
  return (
    <>
      {customers.error ? <ErrorAlert error={customers.error} /> : <Totals totals={customers.data?.data.totals} />}
      <Table<CustomerTicket>
        size="small"
        className="compact-table"
        rowKey="id"
        loading={customers.isFetching}
        excel={{ source: { path: source.path, query: source.query, select: 'rows' } }}
        dataSource={customers.data?.data.rows ?? []}
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: 'No customer tickets for these filters' }}
        pagination={pagination(customers.data?.meta?.total ?? 0)}
        columns={[
          {
            title: 'Bought by',
            render: (_, r) => (
              <Cell
                top={
                  <>
                    <Tag color="blue">Customer</Tag>
                    <Name text={r.customerName ?? '—'} />
                  </>
                }
                bottom={r.customerMobile ?? ''}
              />
            ),
          },
          { title: 'Through', render: (_, r) => throughCell(r.agentName, r.agentCode, 'No agent') },
          { title: 'Draw', render: (_, r) => drawCell(r, r.category) },
          { title: 'Ticket', render: (_, r) => ticketCell(r.gameType, r.tierName, r.position, r.number) },
          { title: 'Line total', align: 'right', render: (_, r) => amountCell(r) },
          { title: 'Result', render: (_, r) => resultCell(r.status, r.winnings) },
          { title: 'Bought', render: (_, r) => whenCell(r.boughtAt) },
        ]}
      />
    </>
  );
}

/** Two-line table cell: the main value, and a smaller muted line under it. */
function Cell({ top, bottom }: { top: ReactNode; bottom?: ReactNode }) {
  return (
    <div className="cell2">
      <div className="cell2-top">{top}</div>
      {bottom ? <div className="cell2-sub">{bottom}</div> : null}
    </div>
  );
}

/** A name that may be long: cut with … and shown in full on hover. */
function Name({ text }: { text: string }) {
  return (
    <b className="cell-name" title={text}>
      {text}
    </b>
  );
}

/** Owner 2026-12-13: "Draw time" filter — the draw times in the chosen dates, with their lotteries. */
function DrawTimeSelect({ f, onChange }: { f: Filters; onChange: (drawTime: string | undefined) => void }) {
  const times = useApi<{ drawTime: string; lotteries: string[] }[]>(
    `/admin/reports/${gameName(f)}-draw-times`,
    { from: fromDate(f.range[0]), to: fromDate(f.range[1]), subCategoryId: f.subCategoryId },
    { staleTime: 60_000 },
  );
  return (
    <Select
      allowClear
      showSearch
      optionFilterProp="label"
      placeholder="Any draw time"
      aria-label="Draw time"
      value={f.drawTime}
      onChange={(v) => onChange(v)}
      loading={times.isFetching}
      style={{ width: 230 }}
      popupMatchSelectWidth={false}
      options={(times.data?.data ?? []).map((t) => ({
        value: t.drawTime,
        label: `${time(t.drawTime)}${t.lotteries.length ? ` · ${t.lotteries.join(', ')}` : ''}`,
      }))}
    />
  );
}

export function TicketsReportPage() {
  const { identity } = useAuth();
  const canSeeShops = can(identity, ['shops.view', 'reports.finance']);
  const [view, setView] = useState<'numbers' | TicketView>('numbers');
  // owner 2026-12-08: result chips on the each-ticket views
  const [status, setStatus] = useState<ResultFilter>();
  const [f, setF] = useFilters();
  const { page, limit, pagination, reset } = useServerPaging();
  const path = `/admin/reports/${f.game === 'digits' ? 'digit' : 'kubera'}-tickets`;
  const report = useApi<{ rows: TicketRow[]; totals: Figures }>(
    view === 'numbers' ? path : null,
    { ...toQuery(f), page, limit },
    { placeholderData: (p) => p },
  );
  const change = (next: Filters) => {
    setF(next);
    reset();
  };
  return (
    <>
      <PageHeader description="Tickets sold per draw, position and number (PHP Accounts → Digits / Kubera Tickets). Choose All tickets to see every ticket with where it came from: a customer (and their agent) or a shop (and its agent)." />
      <Card className="panel-card" variant="borderless">
        <FilterBar
          value={f}
          onChange={change}
          extra={
            <>
              <DrawTimeSelect f={f} onChange={(drawTime) => change({ ...f, drawTime })} />
              {view === 'numbers' ? (
                <CsvButton path={path} query={toQuery(f)} name="tickets" />
              ) : (
                <CsvButton {...ticketSource(view, f, status)} name={`${view}-tickets`} />
              )}
            </>
          }
        />
        <Segmented
          style={{ marginBottom: 12 }}
          value={view}
          onChange={(v) => setView(v as typeof view)}
          options={[
            { label: 'Per number (totals)', value: 'numbers' },
            { label: 'All tickets', value: 'all' },
            { label: 'Each ticket: customers', value: 'customers' },
            ...(canSeeShops ? [{ label: 'Each ticket: shops', value: 'shops' }] : []),
          ]}
        />
        {view !== 'numbers' ? (
          <>
            <Segmented
              size="small"
              style={{ marginBottom: 12, marginInlineStart: 12 }}
              value={status ?? 'any'}
              onChange={(v) => setStatus(v === 'any' ? undefined : (v as ResultFilter))}
              options={[
                { label: 'All results', value: 'any' },
                { label: 'Won', value: 'won' },
                { label: 'Waiting', value: 'waiting' },
                { label: 'Not won', value: 'lost' },
              ]}
              aria-label="Show tickets with this result"
            />
            <EachTicketTable
              key={`${view}-${status ?? ''}-${JSON.stringify(toQuery(f))}`}
              f={f}
              buyer={view}
              status={status}
            />
          </>
        ) : (
          <>
            {report.error ? <ErrorAlert error={report.error} /> : <Totals totals={report.data?.data.totals} />}
            <Table<TicketRow>
              size="middle"
              rowKey={(r) => `${r.drawId}-${r.position}-${r.number}-${r.gameType ?? ''}-${r.tierName ?? ''}`}
              loading={report.isFetching}
              excel={{ source: { path, query: toQuery(f), select: 'rows' } }}
              dataSource={report.data?.data.rows ?? []}
              scroll={{ x: 'max-content' }}
              locale={{ emptyText: 'No tickets for these filters' }}
              pagination={pagination(report.data?.meta?.total ?? 0)}
              columns={[
                {
                  title: 'Draw',
                  render: (_, r) => (
                    <span>
                      {date(r.drawDate)} <b>{time(r.drawTime)}</b> <span className="muted">#{r.drawId}</span>
                    </span>
                  ),
                },
                { title: 'Lottery', dataIndex: 'category' },
                ...(f.game === 'digits'
                  ? [
                      { title: 'Game', dataIndex: 'gameType', render: (g: string) => <Tag>{g}</Tag> },
                      {
                        title: 'Tier',
                        dataIndex: 'tierName',
                        render: (t: string | null) => t ?? <span className="muted">—</span>,
                      },
                    ]
                  : []),
                { title: 'Position', dataIndex: 'position' },
                {
                  title: 'Number',
                  dataIndex: 'number',
                  render: (n: string) => <span className="mono-number">{n}</span>,
                },
                ...figureColumns<TicketRow>(),
              ]}
            />
          </>
        )}
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ history (per agent)

interface AgentRow extends Figures {
  agentId: number;
  agentName: string;
}

export function HistoryReportPage() {
  const [f, setF] = useFilters();
  const path = `/admin/reports/${f.game === 'digits' ? 'digit' : 'kubera'}-history`;
  const report = useApi<{ rows: AgentRow[]; totals: Figures }>(path, toQuery(f), { placeholderData: (p) => p });
  return (
    <>
      <PageHeader description="Sales and winnings per agent; “Admin” is customers without an agent (PHP Accounts → History)." />
      <Card className="panel-card" variant="borderless">
        <FilterBar value={f} onChange={setF} extra={<CsvButton path={path} query={toQuery(f)} name="history" />} />
        {report.error ? <ErrorAlert error={report.error} /> : <Totals totals={report.data?.data.totals} />}
        <Table<AgentRow>
          rowKey="agentId"
          loading={report.isFetching}
          dataSource={report.data?.data.rows ?? []}
          pagination={clientPaging}
          locale={{ emptyText: 'No sales for these filters' }}
          columns={[
            {
              title: 'Agent',
              dataIndex: 'agentName',
              render: (n: string, r) => (r.agentId === 0 ? <Tag>Admin</Tag> : n),
            },
            ...figureColumns<AgentRow>(),
          ]}
        />
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ payments / accounts (per agent or customer)

interface GroupRow extends Figures {
  /** per agent: the agent (0 = Admin); per customer: the customer's agent, null when none */
  agentId?: number | null;
  agentName?: string | null;
  agentCode?: string | null;
  userId?: number;
  customerName?: string | null;
  customerMobile?: string | null;
  allGamesSales?: string;
  breakdown?: (Figures & { gameType?: string; tierName?: string; position?: string; rate?: string })[];
}

const groupColumns = (view: 'agent' | 'customer'): TableColumnsType<GroupRow> =>
  view === 'agent'
    ? [{ title: 'Agent', render: (_, r) => (r.agentId === 0 ? <Tag>Admin</Tag> : r.agentName) }]
    : [
        {
          title: 'Customer',
          render: (_, r) => (
            <span>
              {r.customerName ?? '—'}{' '}
              <span className="muted">
                #{r.userId} · {r.customerMobile}
              </span>
            </span>
          ),
        },
        {
          // owner 2026-12-14: which agent each customer belongs to (from the customer record)
          title: 'Agent',
          render: (_, r) =>
            r.agentId ? (
              <span>
                {r.agentName}
                {r.agentCode ? <span className="muted"> · {r.agentCode}</span> : null}
              </span>
            ) : (
              <Tag>No agent</Tag>
            ),
        },
      ];

type Part = NonNullable<GroupRow['breakdown']>[number];

const breakdownTable = (r: GroupRow) => (
  <Table<Part>
    size="small"
    pagination={false}
    rowKey={(p) => `${p.gameType ?? ''}${p.tierName ?? ''}${p.position ?? ''}`}
    dataSource={r.breakdown ?? []}
    columns={[
      {
        title: 'Part',
        render: (_, p) =>
          p.position
            ? `Position ${p.position}`
            : !p.tierName || p.tierName === p.gameType
              ? p.gameType
              : `${p.gameType} · ${p.tierName}`,
      },
      ...(r.breakdown?.[0]?.rate
        ? [{ title: 'Price per ticket', dataIndex: 'rate', align: 'right' as const, render: money }]
        : []),
      ...figureColumns<Part>(),
    ]}
  />
);

function GroupedReport({ kind }: { kind: 'payments' | 'accounts' }) {
  const [f, setF] = useFilters();
  const [view, setView] = useState<'agent' | 'customer'>('agent');
  const path = `/admin/reports/${kind}`;
  const query = { ...toQuery(f), game: f.game, view };
  const report = useApi<{ rows: GroupRow[]; totals: Figures }>(path, query, { placeholderData: (p) => p });
  return (
    <>
      <PageHeader
        description={
          kind === 'payments'
            ? 'Sales, winnings and balance per agent or customer, with the sales of all games in the period (PHP Accounts → Payments).'
            : 'Sales, winnings and balance per agent or customer; open a row for the split by game type and tier (digits) or position (Kubera).'
        }
      />
      <Card className="panel-card" variant="borderless">
        <FilterBar
          value={f}
          onChange={setF}
          extra={
            <>
              <Segmented
                value={view}
                onChange={(v) => setView(v as 'agent' | 'customer')}
                options={[
                  { label: 'Per agent', value: 'agent' },
                  { label: 'Per customer', value: 'customer' },
                ]}
              />
              <CsvButton path={path} query={query} name={kind} />
            </>
          }
        />
        {report.error ? <ErrorAlert error={report.error} /> : <Totals totals={report.data?.data.totals} />}
        <Table<GroupRow>
          rowKey={(r) => String(view === 'agent' ? r.agentId : r.userId)}
          loading={report.isFetching}
          dataSource={report.data?.data.rows ?? []}
          pagination={clientPaging}
          scroll={{ x: 'max-content' }}
          locale={{ emptyText: 'No sales for these filters' }}
          expandable={
            kind === 'accounts'
              ? { expandedRowRender: breakdownTable, rowExpandable: (r) => Boolean(r.breakdown?.length) }
              : undefined
          }
          columns={[
            ...groupColumns(view),
            ...figureColumns<GroupRow>(),
            ...(kind === 'payments'
              ? [
                  {
                    title: 'Sales of all games',
                    dataIndex: 'allGamesSales',
                    align: 'right' as const,
                    render: (v: string) => <span className="tabular">{money(v)}</span>,
                  },
                ]
              : []),
          ]}
        />
      </Card>
    </>
  );
}

export const PaymentsReportPage = () => <GroupedReport kind="payments" />;
export const AccountsReportPage = () => <GroupedReport kind="accounts" />;

// ------------------------------------------------------------------ game-wise

interface GameWiseRow extends Figures {
  subCategoryId: number;
  category: string | null;
  drawTime: string;
  breakdown?: GroupRow['breakdown'];
}

export function GameWiseReportPage() {
  const [f, setF] = useFilters();
  const query = { ...toQuery(f), game: f.game, breakdown: 'true' };
  const report = useApi<{ rows: GameWiseRow[]; totals: Figures }>('/admin/reports/game-wise', query, {
    placeholderData: (p) => p,
  });
  return (
    <>
      <PageHeader description="Sales, winnings and balance per lottery and draw time; open a row for the split and the price per ticket." />
      <Card className="panel-card" variant="borderless">
        <FilterBar
          value={f}
          onChange={setF}
          extra={<CsvButton path="/admin/reports/game-wise" query={query} name="game-wise" />}
        />
        {report.error ? <ErrorAlert error={report.error} /> : <Totals totals={report.data?.data.totals} />}
        <Table<GameWiseRow>
          rowKey={(r) => `${r.subCategoryId}-${r.drawTime}`}
          loading={report.isFetching}
          dataSource={report.data?.data.rows ?? []}
          pagination={clientPaging}
          locale={{ emptyText: 'No sales for these filters' }}
          expandable={{
            expandedRowRender: (r) => breakdownTable(r as GroupRow),
            rowExpandable: (r) => Boolean(r.breakdown?.length),
          }}
          columns={[
            { title: 'Lottery', dataIndex: 'category' },
            { title: 'Draw', className: 'nowrap', dataIndex: 'drawTime', render: (t: string) => <b>{time(t)}</b> },
            ...figureColumns<GameWiseRow>(),
          ]}
        />
      </Card>
    </>
  );
}
