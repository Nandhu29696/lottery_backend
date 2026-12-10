import { CheckCircleFilled, ClockCircleOutlined, CloseCircleOutlined, DownloadOutlined } from '@ant-design/icons';
import { App, Button, Card, DatePicker, Segmented, Select, Space, Tag } from 'antd';
import { Table } from '../../components/ExcelTable';
import dayjs, { type Dayjs } from 'dayjs';
import { useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { download } from '../../api/client';
import { useApi } from '../../api/hooks';
import { BrandSelect, fromDate, PageHeader } from '../../components/common';
import { ErrorAlert } from '../../components/ErrorAlert';
import { messageOf } from '../../lib/errors';
import { count, date, dateTime, money, time } from '../../lib/format';
import type { Customer } from '../customers/CustomersPage';
import { PAGE_SIZE, PAGE_SIZE_OPTIONS, clientPaging } from '../../components/paging';

/*
 * Plan P1 (CUSTOMER_AGENT_SHOP_PLAN.md §2): what my customers bought (Tickets) and
 * who bought (Buyers). Every call goes to /api/v1/agent/…; the server takes the
 * agent id from the sign-in token, so only the agent's own customers appear.
 */

type Game = 'digits' | 'kubera';
type Status = 'won' | 'lost' | 'waiting';

interface TicketRow {
  id: number;
  userId: number;
  customerName: string | null;
  customerMobile: string | null;
  drawId: number;
  drawDate: string | null;
  drawTime: string | null;
  category: string | null;
  position: string;
  number: string;
  gameType: string | null;
  tierName?: string | null;
  count: number;
  amount: string;
  winnings: string;
  status: Status;
  boughtAt: string | null;
}
interface Figures {
  count: number;
  sales: string;
  winnings: string;
  balance: string;
}
interface BuyerRow {
  userId: number;
  customerName: string | null;
  customerMobile: string | null;
  purchases: number;
  tickets: number;
  sales: string;
  winnings: string;
  balance: string;
  lastBoughtAt: string | null;
}

/** Status = icon + label + colour (never colour alone). */
const STATUS_VIEW: Record<Status, { label: string; color: string; icon: ReactNode }> = {
  won: { label: 'Won', color: 'success', icon: <CheckCircleFilled /> },
  lost: { label: 'Not won', color: 'default', icon: <CloseCircleOutlined /> },
  waiting: { label: 'Waiting for result', color: 'processing', icon: <ClockCircleOutlined /> },
};

const PRESETS = [
  { label: 'Today', value: [dayjs(), dayjs()] as [Dayjs, Dayjs] },
  { label: 'Last 7 days', value: [dayjs().subtract(6, 'day'), dayjs()] as [Dayjs, Dayjs] },
  { label: 'Last 30 days', value: [dayjs().subtract(29, 'day'), dayjs()] as [Dayjs, Dayjs] },
  { label: 'Last 90 days', value: [dayjs().subtract(89, 'day'), dayjs()] as [Dayjs, Dayjs] },
];

function RangeField({ value, onChange }: { value: [Dayjs, Dayjs]; onChange: (v: [Dayjs, Dayjs]) => void }) {
  return (
    <DatePicker.RangePicker
      value={value}
      format="DD-MM-YYYY"
      allowClear={false}
      presets={PRESETS}
      onChange={(v) => v && v[0] && v[1] && onChange([v[0], v[1]])}
    />
  );
}

function CsvButton({ path, query, name }: { path: string; query: Record<string, unknown>; name: string }) {
  const { message } = App.useApp();
  return (
    <Button
      icon={<DownloadOutlined />}
      onClick={() =>
        download(path, { ...query, format: 'csv' } as never, `${name}.csv`).catch((e: unknown) =>
          message.error(messageOf(e)),
        )
      }
    >
      Download CSV
    </Button>
  );
}

function Totals({ items }: { items: [string, string][] }) {
  return (
    <div className="result-stats" style={{ marginBottom: 16 }}>
      {items.map(([label, value]) => (
        <div key={label}>
          <span>{label}</span>
          <b>{value}</b>
        </div>
      ))}
    </div>
  );
}

/** Every ticket my customers bought, one row per ticket line. */
export function MyTicketsPage() {
  const [params] = useSearchParams();
  const initialUser = Number(params.get('userId')) || undefined;
  const [game, setGame] = useState<Game>('digits');
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().subtract(29, 'day'), dayjs()]);
  const [userId, setUserId] = useState<number | undefined>(initialUser);
  const [subCategoryId, setSub] = useState<number | undefined>();
  const [status, setStatus] = useState<Status | undefined>();
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const customers = useApi<Customer[]>('/agent/users', { limit: 100 }, { staleTime: 60_000 });

  const filter = {
    game,
    from: fromDate(range[0]),
    to: fromDate(range[1]),
    userId,
    subCategoryId,
    status,
  };
  const report = useApi<{ rows: TicketRow[]; totals: Figures }>(
    '/agent/tickets',
    { ...filter, page, limit },
    { placeholderData: (p) => p },
  );
  const change = (apply: () => void) => {
    apply();
    setPage(1);
  };
  const t = report.data?.data.totals;

  return (
    <>
      <PageHeader
        description="Every ticket your customers bought: who, which draw and number, the amount, and whether it won."
        actions={<CsvButton path="/agent/tickets" query={filter} name={`my-${game}-tickets`} />}
      />
      <Card className="panel-card" variant="borderless">
        <Space wrap style={{ marginBottom: 16 }}>
          <Segmented
            value={game}
            onChange={(v) =>
              change(() => {
                setGame(v as Game);
                setSub(undefined);
              })
            }
            options={[
              { label: 'Digit games', value: 'digits' },
              { label: 'Kubera', value: 'kubera' },
            ]}
          />
          <RangeField value={range} onChange={(v) => change(() => setRange(v))} />
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="All my customers"
            value={userId}
            onChange={(v) => change(() => setUserId(v))}
            style={{ width: 220 }}
            options={(customers.data?.data ?? []).map((c) => ({ value: c.id, label: `${c.name} · ${c.mobile}` }))}
          />
          <BrandSelect
            kind={game}
            allowClear
            placeholder="Any lottery"
            value={subCategoryId}
            onChange={(v) => change(() => setSub(v))}
            style={{ width: 180 }}
          />
          <Select
            allowClear
            placeholder="Any result"
            value={status}
            onChange={(v) => change(() => setStatus(v))}
            style={{ width: 180 }}
            options={(Object.keys(STATUS_VIEW) as Status[]).map((s) => ({ value: s, label: STATUS_VIEW[s].label }))}
          />
        </Space>
        {report.error ? <ErrorAlert error={report.error} /> : null}
        {t ? (
          <Totals
            items={[
              ['Tickets', count(t.count)],
              ['Amount', money(t.sales)],
              ['Winnings', money(t.winnings)],
            ]}
          />
        ) : null}
        <Table<TicketRow>
          rowKey="id"
          size="middle"
          scroll={{ x: 'max-content' }}
          loading={report.isFetching}
          excel={{ source: { path: '/agent/tickets', query: filter, select: 'rows' } }}
          dataSource={report.data?.data.rows ?? []}
          locale={{ emptyText: 'No tickets for these filters. Try a longer period.' }}
          pagination={{
            current: page,
            pageSize: limit,
            total: report.data?.meta?.total ?? 0,
            showSizeChanger: true,
            pageSizeOptions: PAGE_SIZE_OPTIONS,
            showTotal: (n) => `${n} tickets`,
            onChange: (p, l) => {
              setPage(l !== limit ? 1 : p);
              setLimit(l);
            },
          }}
          columns={[
            { title: 'Bought', className: 'nowrap', dataIndex: 'boughtAt', render: (v: string | null) => dateTime(v) },
            {
              title: 'Customer',
              render: (_, r) => (
                <span>
                  {r.customerName ?? '—'} <span className="muted">{r.customerMobile ?? ''}</span>
                </span>
              ),
            },
            {
              title: 'Draw',
              render: (_, r) => (
                <span>
                  {r.category ?? '—'}{' '}
                  <span className="muted">
                    {date(r.drawDate)} {time(r.drawTime)}
                  </span>
                </span>
              ),
            },
            {
              title: 'Ticket',
              render: (_, r) => (
                <Space size={6}>
                  <span className="mono-number">{r.number}</span>
                  <Tag>
                    {r.position}
                    {r.gameType ? ` · ${r.gameType}` : ''}
                    {r.tierName ? ` · ${r.tierName}` : ''}
                  </Tag>
                </Space>
              ),
            },
            { title: 'Count', dataIndex: 'count', align: 'right', render: (n: number) => count(n) },
            {
              title: 'Amount',
              dataIndex: 'amount',
              align: 'right',
              render: (v: string) => <span className="tabular">{money(v)}</span>,
            },
            {
              title: 'Winnings',
              dataIndex: 'winnings',
              align: 'right',
              render: (v: string) => <b className="tabular">{Number(v) > 0 ? money(v) : '—'}</b>,
            },
            {
              title: 'Result',
              dataIndex: 'status',
              render: (s: Status) => (
                <Tag color={STATUS_VIEW[s].color} icon={STATUS_VIEW[s].icon}>
                  {STATUS_VIEW[s].label}
                </Tag>
              ),
            },
          ]}
        />
      </Card>
    </>
  );
}

/** Who bought: one row per customer in the period. */
export function MyBuyersPage() {
  const navigate = useNavigate();
  const [game, setGame] = useState<Game | 'all'>('all');
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().subtract(29, 'day'), dayjs()]);
  const filter = { game, from: fromDate(range[0]), to: fromDate(range[1]) };
  const report = useApi<{
    rows: BuyerRow[];
    totals: { buyers: number; tickets: number; sales: string; winnings: string; balance: string };
  }>('/agent/buyers', filter, { placeholderData: (p) => p });
  const t = report.data?.data.totals;

  return (
    <>
      <PageHeader
        description="Which of your customers bought in the period, how many tickets and for how much. Open a buyer to see the tickets."
        actions={<CsvButton path="/agent/buyers" query={filter} name="my-buyers" />}
      />
      <Card className="panel-card" variant="borderless">
        <Space wrap style={{ marginBottom: 16 }}>
          <Segmented
            value={game}
            onChange={(v) => setGame(v as Game | 'all')}
            options={[
              { label: 'All games', value: 'all' },
              { label: 'Digit games', value: 'digits' },
              { label: 'Kubera', value: 'kubera' },
            ]}
          />
          <RangeField value={range} onChange={setRange} />
        </Space>
        {report.error ? <ErrorAlert error={report.error} /> : null}
        {t ? (
          <Totals
            items={[
              ['Buyers', count(t.buyers)],
              ['Tickets', count(t.tickets)],
              ['Amount', money(t.sales)],
              ['Winnings', money(t.winnings)],
            ]}
          />
        ) : null}
        <Table<BuyerRow>
          rowKey="userId"
          size="middle"
          scroll={{ x: 'max-content' }}
          loading={report.isFetching}
          dataSource={report.data?.data.rows ?? []}
          pagination={clientPaging}
          locale={{ emptyText: 'Nobody bought in these dates' }}
          columns={[
            {
              title: 'Customer',
              render: (_, r) => (
                <span>
                  {r.customerName ?? '—'} <span className="muted">{r.customerMobile ?? ''}</span>
                </span>
              ),
            },
            { title: 'Purchases', dataIndex: 'purchases', align: 'right', render: (n: number) => count(n) },
            { title: 'Tickets', dataIndex: 'tickets', align: 'right', render: (n: number) => count(n) },
            {
              title: 'Amount',
              dataIndex: 'sales',
              align: 'right',
              render: (v: string) => <b className="tabular">{money(v)}</b>,
            },
            {
              title: 'Winnings',
              dataIndex: 'winnings',
              align: 'right',
              render: (v: string) => <span className="tabular">{money(v)}</span>,
            },
            {
              title: 'Last purchase',
              className: 'nowrap',
              dataIndex: 'lastBoughtAt',
              render: (v: string | null) => dateTime(v),
            },
            {
              title: '',
              className: 'nowrap',
              align: 'right',
              fixed: 'right',
              render: (_, r) => <Button onClick={() => navigate(`/agent/tickets?userId=${r.userId}`)}>Tickets</Button>,
            },
          ]}
        />
      </Card>
    </>
  );
}
