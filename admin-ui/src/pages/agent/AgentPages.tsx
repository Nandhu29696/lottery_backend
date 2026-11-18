import { UserOutlined } from '@ant-design/icons';
import { Avatar, Button, Card, DatePicker, Input, Space, Table, Tabs } from 'antd';
import { useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import { useState } from 'react';
import { useApi } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { fromDate, PageHeader } from '../../components/common';
import { DataTable } from '../../components/DataTable';
import { ErrorAlert } from '../../components/ErrorAlert';
import { count, date, money, time } from '../../lib/format';
import { CommissionsTab } from '../agents/AgentsPage';
import { CommissionReportPage } from '../agents/CommissionReportPage';
import type { Customer } from '../customers/CustomersPage';
import type { AgentDashboard } from '../dashboard/types';
import { KuberaPricesPage } from '../games/KuberaPricesPage';
import { PriceTablesPage } from '../games/PriceTablesPage';
import { TransactionsPage } from '../money/TransactionsPage';

/*
 * Phase A8 — the agent panel (PHP Agent controller). Every call goes to /api/v1/agent/…,
 * where the server takes the agent id from the sign-in token: an agent only ever sees
 * their own customers, prices, commission and payouts.
 */

/** Commission balance, paid out and customers — the same figures as the agent dashboard. */
function useAgentSummary() {
  return useApi<AgentDashboard>('/agent/dashboard', { days: 7 }, { staleTime: 30_000 });
}

function SummaryStats() {
  const summary = useAgentSummary();
  const s = summary.data?.data;
  if (summary.error) return <ErrorAlert error={summary.error} />;
  return (
    <div className="result-stats" style={{ marginBottom: 16 }}>
      <div>
        <span>Commission balance (not yet paid out)</span>
        <b>{s ? money(s.commissionBalance) : '…'}</b>
      </div>
      <div>
        <span>Paid out so far</span>
        <b>{s ? money(s.paidOut) : '…'}</b>
      </div>
      <div>
        <span>Total sales of my customers</span>
        <b>{s ? money(s.totalSales) : '…'}</b>
      </div>
    </div>
  );
}

/** PHP Agent → User Management → User List. */
export function MyCustomersPage() {
  const { identity } = useAuth();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  return (
    <>
      <PageHeader
        description={`Customers who joined with your referral code${identity ? ` (${identity.name})` : ''}. They buy at your prices.`}
      />
      <Card className="panel-card" variant="borderless">
        <Space wrap style={{ marginBottom: 16 }}>
          <Input.Search
            allowClear
            placeholder="Name or mobile"
            onSearch={(v) => setSearch(v.trim())}
            style={{ width: 260 }}
          />
        </Space>
        <DataTable<Customer>
          path="/agent/users"
          rowKey="id"
          query={{ search: search || undefined }}
          emptyText={search ? 'No customer matches' : 'No customers yet — share your referral code'}
          columns={[
            {
              title: 'Customer',
              render: (_, c) => (
                <Space>
                  <Avatar size="small" src={c.profileImageUrl ?? undefined} icon={<UserOutlined />} />
                  <span>
                    {c.name} <span className="muted">#{c.id}</span>
                  </span>
                </Space>
              ),
            },
            { title: 'Mobile', dataIndex: 'mobile' },
            {
              title: 'Wallet',
              dataIndex: 'wallet',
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
              title: '',
              align: 'right',
              render: (_, c) => <Button onClick={() => navigate(`/agent/tickets?userId=${c.id}`)}>Tickets</Button>,
            },
          ]}
        />
      </Card>
    </>
  );
}

/** PHP Agent → User Management → Transactions (the PHP link was never implemented). */
export function MyTransactionsPage() {
  return <TransactionsPage agent />;
}

/** PHP Agent → Lottery Games → Add New Ticket & Amount (own tables only). */
export function MyPricesPage() {
  return (
    <Tabs
      destroyOnHidden
      items={[
        { key: 'digits', label: 'Digit games', children: <PriceTablesPage agent /> },
        {
          key: 'kubera',
          label: 'Kubera',
          children: (
            <>
              <PageHeader description="The price of one Kubera ticket for my customers and what a winning ticket pays." />
              <KuberaPricesPage agent embedded />
            </>
          ),
        },
      ]}
    />
  );
}

/** PHP Agent → Earnings → Commission Earned / Earned History, plus the rules the admin set. */
export function MyCommissionPage() {
  const { identity } = useAuth();
  return (
    <>
      <PageHeader description="Commission on every ticket your customers buy and on their winning tickets. The admin sets the rules and pays the balance out." />
      <SummaryStats />
      <Tabs
        destroyOnHidden
        items={[
          { key: 'earned', label: 'Earned per draw', children: <CommissionReportPage agent embedded /> },
          {
            key: 'rules',
            label: 'My commission rules',
            children: identity ? (
              <Card className="panel-card" variant="borderless">
                <CommissionsTab agent={{ id: identity.id }} own />
              </Card>
            ) : null,
          },
        ]}
      />
    </>
  );
}

interface Payout {
  id: number;
  date: string;
  time: string;
  amount: string;
}

/** PHP Agent → Earnings → Payout History. */
export function MyPayoutsPage() {
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().subtract(89, 'day'), dayjs()]);
  const payouts = useApi<{ payouts: Payout[]; total: string }>(
    '/agent/payouts',
    { from: fromDate(range[0]), to: fromDate(range[1]) },
    { placeholderData: (p) => p },
  );
  const list = payouts.data?.data.payouts ?? [];
  return (
    <>
      <PageHeader description="Commission the admin paid you. Each payout lowers your commission balance." />
      <SummaryStats />
      <Card
        className="panel-card"
        variant="borderless"
        title={`Payouts in these dates · ${money(payouts.data?.data.total)}`}
        extra={
          <DatePicker.RangePicker
            value={range}
            format="DD-MM-YYYY"
            allowClear={false}
            onChange={(v) => v && v[0] && v[1] && setRange([v[0], v[1]])}
            presets={[
              { label: 'Last 30 days', value: [dayjs().subtract(29, 'day'), dayjs()] },
              { label: 'Last 90 days', value: [dayjs().subtract(89, 'day'), dayjs()] },
              { label: 'This year', value: [dayjs().startOf('year'), dayjs()] },
            ]}
          />
        }
      >
        {payouts.error ? <ErrorAlert error={payouts.error} /> : null}
        <Table<Payout>
          rowKey="id"
          size="middle"
          loading={payouts.isFetching}
          dataSource={list}
          pagination={{ pageSize: 15, hideOnSinglePage: true }}
          locale={{ emptyText: 'No payouts in these dates' }}
          footer={list.length > 1 ? () => <span className="muted">{count(list.length)} payouts</span> : undefined}
          columns={[
            { title: 'Date', render: (_, p) => `${date(p.date)} ${time(p.time)}` },
            {
              title: 'Paid to me',
              dataIndex: 'amount',
              align: 'right',
              render: (v: string) => <b className="tabular">{money(v)}</b>,
            },
          ]}
        />
      </Card>
    </>
  );
}

export { MyBuyersPage, MyTicketsPage } from './AgentTicketsPages';
