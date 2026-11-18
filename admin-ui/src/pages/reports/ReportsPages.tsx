import { DownloadOutlined } from '@ant-design/icons';
import {
  App,
  Button,
  Card,
  DatePicker,
  InputNumber,
  Segmented,
  Select,
  Space,
  Table,
  Tag,
  type TableColumnsType,
} from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useState, type ReactNode } from 'react';
import { download } from '../../api/client';
import { useApi } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { BrandSelect, fromDate, PageHeader } from '../../components/common';
import { ErrorAlert } from '../../components/ErrorAlert';
import { messageOf } from '../../lib/errors';
import { count, date, money, time } from '../../lib/format';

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
}

function useFilters(initialDays = 30) {
  return useState<Filters>({ game: 'digits', range: [dayjs().subtract(initialDays - 1, 'day'), dayjs()] });
}

const toQuery = (f: Filters) => ({
  from: fromDate(f.range[0]),
  to: fromDate(f.range[1]),
  agentId: f.agentId,
  subCategoryId: f.subCategoryId,
  userId: f.userId ?? undefined,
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
        onChange={(g) => onChange({ ...value, game: g as Game, subCategoryId: undefined })}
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

export function TicketsReportPage() {
  const [f, setF] = useFilters(7);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);
  const path = `/admin/reports/${f.game === 'digits' ? 'digit' : 'kubera'}-tickets`;
  const report = useApi<{ rows: TicketRow[]; totals: Figures }>(
    path,
    { ...toQuery(f), page, limit },
    { placeholderData: (p) => p },
  );
  const change = (next: Filters) => {
    setF(next);
    setPage(1);
  };
  return (
    <>
      <PageHeader description="Tickets sold per draw, position and number (PHP Accounts → Digits / Kubera Tickets)." />
      <Card className="panel-card" variant="borderless">
        <FilterBar value={f} onChange={change} extra={<CsvButton path={path} query={toQuery(f)} name="tickets" />} />
        {report.error ? <ErrorAlert error={report.error} /> : <Totals totals={report.data?.data.totals} />}
        <Table<TicketRow>
          size="middle"
          rowKey={(r) => `${r.drawId}-${r.position}-${r.number}-${r.gameType ?? ''}-${r.tierName ?? ''}`}
          loading={report.isFetching}
          dataSource={report.data?.data.rows ?? []}
          scroll={{ x: 'max-content' }}
          locale={{ emptyText: 'No tickets for these filters' }}
          pagination={{
            current: page,
            pageSize: limit,
            total: report.data?.meta?.total ?? 0,
            showSizeChanger: true,
            pageSizeOptions: [20, 50, 100],
            onChange: (p, l) => {
              setPage(l !== limit ? 1 : p);
              setLimit(l);
            },
          }}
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
            { title: 'Number', dataIndex: 'number', render: (n: string) => <span className="mono-number">{n}</span> },
            ...figureColumns<TicketRow>(),
          ]}
        />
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
  const [f, setF] = useFilters(30);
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
          pagination={false}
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
  agentId?: number;
  agentName?: string;
  userId?: number;
  customerName?: string | null;
  customerMobile?: string | null;
  allGamesSales?: string;
  breakdown?: (Figures & { gameType?: string; tierName?: string; position?: string; rate?: string })[];
}

const groupColumn = (view: 'agent' | 'customer'): TableColumnsType<GroupRow>[number] =>
  view === 'agent'
    ? { title: 'Agent', render: (_, r) => (r.agentId === 0 ? <Tag>Admin</Tag> : r.agentName) }
    : {
        title: 'Customer',
        render: (_, r) => (
          <span>
            {r.customerName ?? '—'}{' '}
            <span className="muted">
              #{r.userId} · {r.customerMobile}
            </span>
          </span>
        ),
      };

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
  const [f, setF] = useFilters(30);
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
          rowKey={(r) => String(r.agentId ?? r.userId)}
          loading={report.isFetching}
          dataSource={report.data?.data.rows ?? []}
          pagination={{ pageSize: 50, hideOnSinglePage: true }}
          scroll={{ x: 'max-content' }}
          locale={{ emptyText: 'No sales for these filters' }}
          expandable={
            kind === 'accounts'
              ? { expandedRowRender: breakdownTable, rowExpandable: (r) => Boolean(r.breakdown?.length) }
              : undefined
          }
          columns={[
            groupColumn(view),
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
  const [f, setF] = useFilters(30);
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
          pagination={false}
          locale={{ emptyText: 'No sales for these filters' }}
          expandable={{
            expandedRowRender: (r) => breakdownTable(r as GroupRow),
            rowExpandable: (r) => Boolean(r.breakdown?.length),
          }}
          columns={[
            { title: 'Lottery', dataIndex: 'category' },
            { title: 'Draw', dataIndex: 'drawTime', render: (t: string) => <b>{time(t)}</b> },
            ...figureColumns<GameWiseRow>(),
          ]}
        />
      </Card>
    </>
  );
}
