import {
  AuditOutlined,
  BankOutlined,
  CalendarOutlined,
  CustomerServiceOutlined,
  DollarOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
  TrophyOutlined,
  UserDeleteOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Button, Card, Empty, List, Segmented, Skeleton, Tag, Tooltip, Typography } from 'antd';
import { Table } from '../../components/ExcelTable';
import { useState } from 'react';
import { api } from '../../api/client';
import { useAuth } from '../../auth/AuthProvider';
import { can, roleLabel, type Identity } from '../../auth/identity';
import { ErrorAlert } from '../../components/ErrorAlert';
import { count, date, dateTime, money, moneyCompact, time, todayIst } from '../../lib/format';
import { VIZ } from '../../theme';
import { CardLink, DrawStatusBadge, StatTile, TrendCard, type TrendMeasure } from './parts';
import type { AdminDashboard, AgentDashboard, AgentDrawCommission, TodayDraw } from './types';

const PERIODS = [
  { label: '7 days', value: 7 },
  { label: '14 days', value: 14 },
  { label: '30 days', value: 30 },
  { label: '90 days', value: 90 },
];

function greeting(): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date()),
  );
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

const todayLong = () =>
  new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date());

/** Date, greeting and role above the figures (the dashboard has no separate page title). */
function DashHeading({ identity }: { identity: Identity }) {
  return (
    <div className="dash-heading">
      <div>
        <div className="hero-eyebrow">{todayLong()}</div>
        <h1 className="hero-greeting">
          {greeting()}, {identity.name}
        </h1>
      </div>
      <span className="role-chip">{roleLabel(identity)}</span>
    </div>
  );
}

const TREND_TITLE: Record<TrendMeasure, string> = {
  sales: 'Sales by draw date',
  winnings: 'Winnings by draw date',
  tickets: 'Tickets by draw date',
};

function Toolbar(props: {
  days: number;
  onDays: (d: number) => void;
  measure?: TrendMeasure;
  onMeasure?: (m: TrendMeasure) => void;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  return (
    <div className="dash-toolbar">
      <h2 className="section-title">Performance</h2>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {props.measure && props.onMeasure ? (
          <Segmented
            value={props.measure}
            onChange={(v) => props.onMeasure!(v as TrendMeasure)}
            options={[
              { label: 'Sales', value: 'sales' },
              { label: 'Winnings', value: 'winnings' },
              { label: 'Tickets', value: 'tickets' },
            ]}
          />
        ) : null}
        <Segmented value={props.days} onChange={(v) => props.onDays(Number(v))} options={PERIODS} />
        <Tooltip title="Refresh">
          <Button icon={<ReloadOutlined />} onClick={props.onRefresh} loading={props.refreshing} aria-label="Refresh" />
        </Tooltip>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ admin / staff

function DrawQueue({ draws, withMoney, identity }: { draws: TodayDraw[]; withMoney: boolean; identity: Identity }) {
  const [filter, setFilter] = useState<'all' | 'action' | 'selling'>('all');
  const due = draws.filter((d) => d.status === 'awaiting_result').length;
  const shown = draws.filter((d) =>
    filter === 'all' ? true : filter === 'action' ? d.status === 'awaiting_result' : d.status === 'open',
  );
  const resultsLink = can(identity, ['results.view', 'results.declare']);
  return (
    <Card
      className="panel-card"
      variant="borderless"
      title={
        <span>
          Today’s draws{' '}
          {due ? (
            <Tag color="red" style={{ marginInlineStart: 8 }}>
              {due} result{due > 1 ? 's' : ''} due
            </Tag>
          ) : null}
        </span>
      }
      extra={
        <Segmented
          size="small"
          value={filter}
          onChange={(v) => setFilter(v as typeof filter)}
          options={[
            { label: 'All', value: 'all' },
            { label: 'Result due', value: 'action' },
            { label: 'Selling', value: 'selling' },
          ]}
        />
      }
    >
      {draws.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No draws are scheduled for today" />
      ) : (
        <Table<TodayDraw>
          size="small"
          rowKey={(d) => `${d.kind}-${d.drawId}`}
          dataSource={shown}
          pagination={shown.length > 10 ? { pageSize: 10, size: 'small' } : false}
          locale={{ emptyText: 'Nothing here right now' }}
          columns={[
            {
              title: 'Draw',
              className: 'nowrap',
              dataIndex: 'drawTime',
              render: (t: string) => <span className="tabular">{time(t)}</span>,
            },
            {
              title: 'Lottery',
              render: (_, d) => (
                <span>
                  {d.lottery ?? '—'}{' '}
                  <span className="muted" style={{ fontSize: 12 }}>
                    · {d.kind === 'digits' ? 'Digits' : 'Kubera'}
                  </span>
                </span>
              ),
            },
            {
              title: 'Status',
              dataIndex: 'status',
              render: (s: TodayDraw['status']) => <DrawStatusBadge status={s} />,
            },
            {
              title: 'Tickets',
              dataIndex: 'tickets',
              align: 'right',
              render: (n: number) => <span className="tabular">{count(n)}</span>,
            },
            ...(withMoney
              ? [
                  {
                    title: 'Sales',
                    dataIndex: 'sales',
                    align: 'right' as const,
                    render: (v: string) => <span className="tabular">{money(v)}</span>,
                  },
                ]
              : []),
          ]}
        />
      )}
      {resultsLink && due ? (
        <div style={{ marginTop: 12 }}>
          <CardLink to="/results/digits">Go to results →</CardLink>
        </div>
      ) : null}
    </Card>
  );
}

const APPROVAL_LABEL: Record<string, string> = {
  'result.declare.digits': 'Digit result',
  'result.declare.kubera': 'Kubera result',
  'customer.wallet_adjust': 'Wallet change',
};

function ApprovalQueue({ data }: { data: NonNullable<AdminDashboard['approvals']> }) {
  return (
    <Card
      className="panel-card"
      variant="borderless"
      title={
        <span>
          Waiting for your approval{' '}
          {data.pending ? (
            <Tag color="gold" style={{ marginInlineStart: 8 }}>
              {data.pending}
            </Tag>
          ) : null}
        </span>
      }
      extra={<CardLink to="/money/approvals">Open approvals</CardLink>}
    >
      {data.latest.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nothing is waiting for approval" />
      ) : (
        <List
          dataSource={data.latest}
          renderItem={(a) => (
            <List.Item>
              <List.Item.Meta
                avatar={
                  <span className="stat-tile-icon tone-gold">
                    <SafetyCertificateOutlined />
                  </span>
                }
                title={`${APPROVAL_LABEL[a.type] ?? a.type}${a.entity?.id ? ` · #${a.entity.id}` : ''}`}
                description={`${a.reason ? `${a.reason} · ` : ''}asked ${dateTime(a.requestedAt)}`}
              />
            </List.Item>
          )}
        />
      )}
    </Card>
  );
}

/** Owner 2026-12-14: customers with no activity for more than 15 days. */
function InactiveCustomers({ data }: { data: NonNullable<AdminDashboard['inactiveCustomers']> }) {
  return (
    <Card
      className="panel-card"
      variant="borderless"
      title={
        <span>
          Customers inactive {data.days}+ days{' '}
          {data.count ? (
            <Tag color="orange" style={{ marginInlineStart: 8 }}>
              {count(data.count)}
            </Tag>
          ) : null}
        </span>
      }
      extra={data.count ? <CardLink to="/customers?view=inactive">See all</CardLink> : null}
    >
      {data.latest.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={`Every customer was active in the last ${data.days} days`}
        />
      ) : (
        <List
          dataSource={data.latest}
          renderItem={(c) => (
            <List.Item>
              <List.Item.Meta
                avatar={
                  <span className="stat-tile-icon tone-gold">
                    <UserDeleteOutlined />
                  </span>
                }
                title={`${c.name} · ${c.mobile}`}
                description={
                  c.lastActivityAt
                    ? `Last ${c.lastActivity?.toLowerCase() ?? 'activity'} ${dateTime(c.lastActivityAt)} · ${c.daysInactive} days ago${c.agentName ? ` · agent ${c.agentName}` : ''}`
                    : `No activity recorded${c.agentName ? ` · agent ${c.agentName}` : ''}`
                }
              />
            </List.Item>
          )}
        />
      )}
    </Card>
  );
}

function AdminDashboardView({ identity }: { identity: Identity }) {
  const [days, setDays] = useState(14);
  const withMoney = can(identity, ['dashboard.finance']);
  const [measure, setMeasure] = useState<TrendMeasure>(withMoney ? 'sales' : 'tickets');
  // the India date is part of the key: after midnight the figures load again for the new day,
  // and figures of another day are never kept on screen as "today" (owner 2026-12-14)
  const day = todayIst();
  const query = useQuery({
    queryKey: ['dashboard', 'admin', days, day],
    queryFn: () => api<AdminDashboard>('/admin/dashboard', { query: { days } }),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[3] === day ? previous : undefined),
  });

  if (query.error) return <ErrorAlert error={query.error} />;
  const data = query.data?.data;
  const ops = data?.operations;
  const fin = data?.finance;
  const ticketsToday = (ops?.today ?? fin?.today)?.tickets;

  return (
    <div className="dash-grid">
      <DashHeading identity={identity} />
      <div className="dash-grid dash-tiles">
        {/* headline card: exactly one big figure */}
        <section className="hero">
          {!data ? (
            <Skeleton active paragraph={{ rows: 1 }} title={false} />
          ) : withMoney && fin ? (
            <>
              <div className="hero-label">Ticket sales for today’s draws · {date(data.date ?? day)}</div>
              <div className="hero-figure">
                {money((Number(fin.today.sales.digits) + Number(fin.today.sales.kubera)).toFixed(2))}
              </div>
              <div className="hero-split">
                <span>
                  <span className="key-swatch" style={{ background: VIZ.digits }} />
                  Digit games <b>{money(fin.today.sales.digits)}</b>
                </span>
                <span>
                  <span className="key-swatch" style={{ background: VIZ.kubera }} />
                  Kubera <b>{money(fin.today.sales.kubera)}</b>
                </span>
                <span>
                  Winnings of today’s draws <b>{money(fin.today.winnings)}</b>
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="hero-label">Tickets sold for today’s draws · {date(data.date ?? day)}</div>
              <div className="hero-figure">{count((ticketsToday?.digits ?? 0) + (ticketsToday?.kubera ?? 0))}</div>
              <div className="hero-split">
                <span>
                  <span className="key-swatch" style={{ background: VIZ.digits }} />
                  Digit games <b>{count(ticketsToday?.digits ?? 0)}</b>
                </span>
                <span>
                  <span className="key-swatch" style={{ background: VIZ.kubera }} />
                  Kubera <b>{count(ticketsToday?.kubera ?? 0)}</b>
                </span>
              </div>
            </>
          )}
        </section>

        {/* tiles */}
        {data ? (
          <>
            {ops ? (
              <>
                <StatTile
                  label="Draws today"
                  value={count(ops.digitDraws.today + ops.kuberaDraws.today)}
                  sub={`${ops.digitDraws.awaitingResult + ops.kuberaDraws.awaitingResult} waiting for a result`}
                  icon={<CalendarOutlined />}
                  to={can(identity, ['results.view', 'results.declare']) ? '/results/digits' : undefined}
                />
                <StatTile
                  label="Customers"
                  value={count(ops.customers)}
                  sub="Registered in the app"
                  icon={<TeamOutlined />}
                  to={can(identity, ['customers.view']) ? '/customers' : undefined}
                />
              </>
            ) : null}
            {fin ? (
              <>
                <StatTile
                  label="Pending deposits"
                  value={moneyCompact(fin.pendingDeposits.amount)}
                  sub={`${count(fin.pendingDeposits.count)} request${fin.pendingDeposits.count === 1 ? '' : 's'} to review${fin.expiredDeposits ? ` · ${count(fin.expiredDeposits)} expired` : ''}`}
                  icon={<WalletOutlined />}
                  tone="gold"
                  title={money(fin.pendingDeposits.amount)}
                  to={can(identity, ['deposits.review']) ? '/money/deposits' : undefined}
                />
                <StatTile
                  label="Pending withdrawals"
                  value={moneyCompact(fin.pendingWithdrawals.amount)}
                  sub={`${count(fin.pendingWithdrawals.count)} request${fin.pendingWithdrawals.count === 1 ? '' : 's'} to pay`}
                  icon={<BankOutlined />}
                  tone="gold"
                  title={money(fin.pendingWithdrawals.amount)}
                  to={can(identity, ['withdrawals.review']) ? '/money/withdrawals' : undefined}
                />
                <StatTile
                  label="Commission owed to agents"
                  value={moneyCompact(fin.commissionPayable)}
                  sub="Earned and not yet paid out"
                  icon={<DollarOutlined />}
                  title={money(fin.commissionPayable)}
                  to={can(identity, ['agents.view', 'agents.payout']) ? '/agents/payouts' : undefined}
                />
                <StatTile
                  label="Admin earnings"
                  value={moneyCompact(fin.adminEarned)}
                  sub="Running total (reset by the earnings job)"
                  icon={<TrophyOutlined />}
                  title={money(fin.adminEarned)}
                />
              </>
            ) : null}
            {ops ? (
              <StatTile
                label="Unread support"
                value={count(ops.unreadSupportRequests)}
                sub="Customer messages"
                icon={<CustomerServiceOutlined />}
                to={can(identity, ['support.manage']) ? '/content/support' : undefined}
              />
            ) : null}
            {data.approvals ? (
              <StatTile
                label="Approvals waiting"
                value={count(data.approvals.pending)}
                sub="Results and wallet changes"
                icon={<AuditOutlined />}
                tone="gold"
                to="/money/approvals"
              />
            ) : null}
          </>
        ) : (
          Array.from({ length: 2 }, (_, i) => (
            <div key={i} className="panel-card stat-tile">
              <Skeleton active paragraph={{ rows: 1 }} />
            </div>
          ))
        )}
      </div>

      {/* charts and queues */}
      {data?.trend ? (
        <>
          <Toolbar
            days={days}
            onDays={setDays}
            measure={withMoney ? measure : undefined}
            onMeasure={withMoney ? setMeasure : undefined}
            onRefresh={() => void query.refetch()}
            refreshing={query.isFetching}
          />
          <div className="dash-grid dash-main">
            <TrendCard
              trend={data.trend}
              measure={withMoney ? measure : 'tickets'}
              title={TREND_TITLE[withMoney ? measure : 'tickets']}
            />
            <div className="dash-grid" style={{ alignContent: 'start' }}>
              {data.approvals ? <ApprovalQueue data={data.approvals} /> : null}
              {data.inactiveCustomers ? <InactiveCustomers data={data.inactiveCustomers} /> : null}
              {ops ? <DrawQueue draws={ops.drawsToday} withMoney={withMoney} identity={identity} /> : null}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------ agent

function AgentDashboardView({ identity }: { identity: Identity }) {
  const [days, setDays] = useState(30);
  const [measure, setMeasure] = useState<TrendMeasure>('sales');
  const query = useQuery({
    queryKey: ['dashboard', 'agent', days],
    queryFn: () => api<AgentDashboard>('/agent/dashboard', { query: { days } }),
    placeholderData: (previous) => previous,
  });
  if (query.error) return <ErrorAlert error={query.error} />;
  const data = query.data?.data;
  return (
    <div className="dash-grid">
      <DashHeading identity={identity} />
      <div className="dash-grid dash-tiles">
        <section className="hero">
          {!data ? (
            <Skeleton active paragraph={{ rows: 1 }} title={false} />
          ) : (
            <>
              <div className="hero-label">Commission balance (not yet paid out)</div>
              <div className="hero-figure">{money(data.commissionBalance)}</div>
              <div className="hero-split">
                <span>
                  Paid out so far <b>{money(data.paidOut)}</b>
                </span>
                <span>
                  My customers <b>{count(data.customers)}</b>
                </span>
                <NewCustomers data={data.newCustomers} />
                {data.referralCode ? (
                  <span className="agent-referral">
                    My referral code{' '}
                    <Typography.Text strong copyable={{ text: data.referralCode, tooltips: ['Copy', 'Copied'] }}>
                      {data.referralCode}
                    </Typography.Text>
                  </span>
                ) : null}
              </div>
            </>
          )}
        </section>
        {data ? (
          <>
            <StatTile
              label="My customers"
              value={count(data.customers)}
              sub={`${count(data.newCustomers.week)} new this week · ${count(data.newCustomers.month)} this month`}
              icon={<TeamOutlined />}
              to="/agent/customers"
            />
            <StatTile
              label="Total sales"
              value={moneyCompact(data.totalSales)}
              sub="All tickets of my customers"
              icon={<DollarOutlined />}
              title={money(data.totalSales)}
            />
            <StatTile
              label="Paid out"
              value={moneyCompact(data.paidOut)}
              sub="Commission received"
              icon={<BankOutlined />}
              title={money(data.paidOut)}
              to="/agent/payouts"
            />
          </>
        ) : null}
      </div>
      {data ? (
        <>
          <Toolbar
            days={days}
            onDays={setDays}
            measure={measure}
            onMeasure={setMeasure}
            onRefresh={() => void query.refetch()}
            refreshing={query.isFetching}
          />
          <TrendCard
            trend={data.trend}
            measure={measure}
            title={`My customers: ${TREND_TITLE[measure].toLowerCase()}`}
          />
          <CommissionByDraw rows={data.commissionByDraw} days={days} />
        </>
      ) : null}
    </div>
  );
}

/** Owner 2026-12-13: customers who joined this week / this month (recorded from `since`). */
function NewCustomers({ data }: { data: AgentDashboard['newCustomers'] }) {
  return (
    <Tooltip
      title={
        data.since
          ? `Customers who joined with your code or were linked to you since ${date(data.weekFrom)} (this week) and ${date(data.monthFrom)} (this month). Join dates are recorded from ${date(data.since)}.`
          : 'Join dates are not recorded on this server yet.'
      }
    >
      <span>
        New this week <b>{count(data.week)}</b> · this month <b>{count(data.month)}</b>
      </span>
    </Tooltip>
  );
}

/** Owner 2026-12-13: the agent's commission per draw in the dashboard period. */
function CommissionByDraw({ rows, days }: { rows: AgentDrawCommission[]; days: number }) {
  const total = (pick: (r: AgentDrawCommission) => string) =>
    rows.reduce((paise, r) => paise + Math.round(Number(pick(r)) * 100), 0) / 100;
  return (
    <Card
      className="panel-card"
      variant="borderless"
      // a grid item: never wider than the page (the table scrolls inside)
      style={{ minWidth: 0 }}
      title={`Commission per draw · last ${days} days`}
      extra={
        <span className="muted">
          {count(rows.length)} draws · commission <b>{money(total((r) => r.commission))}</b>
        </span>
      }
    >
      <Table<AgentDrawCommission>
        rowKey={(r) => `${r.kind}-${r.drawId}`}
        size="small"
        dataSource={rows}
        pagination={rows.length > 10 ? { pageSize: 10, showSizeChanger: false } : false}
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: <Empty description="No commission in this period" /> }}
        excel={{ name: `commission_per_draw_${days}_days` }}
        columns={[
          {
            title: 'Draw',
            render: (_, r) => (
              <span className="nowrap">
                {r.drawDate ? date(r.drawDate) : `#${r.drawId}`} {r.drawTime ? time(r.drawTime) : ''}
              </span>
            ),
          },
          {
            title: 'Lottery',
            render: (_, r) => (
              <>
                {r.lottery ?? '–'} {r.kind === 'kubera' ? <Tag>Kubera</Tag> : null}
              </>
            ),
          },
          { title: 'Tickets', dataIndex: 'tickets', align: 'right', render: (v: number) => count(v) },
          { title: 'Sales', dataIndex: 'sales', align: 'right', render: (v: string) => money(v) },
          {
            title: 'Ticket commission',
            dataIndex: 'ticketCommission',
            align: 'right',
            render: (v: string) => money(v),
          },
          { title: 'Win commission', dataIndex: 'winCommission', align: 'right', render: (v: string) => money(v) },
          {
            title: 'Commission',
            dataIndex: 'commission',
            align: 'right',
            render: (v: string) => <b>{money(v)}</b>,
          },
        ]}
      />
    </Card>
  );
}

/** Start page: the dashboard of the signed-in person's role. */
export function DashboardPage() {
  const { identity } = useAuth();
  if (!identity) return null;
  return identity.type === 'agent' ? (
    <AgentDashboardView identity={identity} />
  ) : (
    <AdminDashboardView identity={identity} />
  );
}
