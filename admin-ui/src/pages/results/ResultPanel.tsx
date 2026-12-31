import {
  CheckCircleFilled,
  ClockCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Empty,
  Input,
  Segmented,
  Skeleton,
  Space,
  Table as AntTable,
  Tag,
  Typography,
  type TableColumnsType,
} from 'antd';
import { Table } from '../../components/ExcelTable';
import { useState } from 'react';
import { ApiError } from '../../api/client';
import { del, post, put, useApi, useApiMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { ErrorAlert } from '../../components/ErrorAlert';
import { messageOf } from '../../lib/errors';
import { count, dateTime, money, time } from '../../lib/format';
import { KUBERA_POSITIONS } from './Bidding';
import { nowIst } from './DrawPicker';

type Kind = 'digits' | 'kubera';

interface Settlement {
  id: number;
  status: string;
  totalWinnings: string;
  totalAgentCommission: string;
  winningLines: number;
  winningUsers: number;
  settledAt: string;
}
interface ResultView {
  drawId: number;
  result: { winningNumber?: string; numbers?: Record<string, string> };
  settlement: Settlement | null;
  winners: {
    id: number;
    user_id: number;
    user_name: string;
    game_type: string;
    selected_position: string;
    number: string;
    count: number;
    amount: string;
    winning_amount: string;
  }[];
}
interface Approval {
  id: number;
  type: string;
  status: string;
  entity: { type: string; id: string | null } | null;
  payload: { winningNumber?: string; numbers?: Record<string, string> };
  requestedAt: string;
}

const base = (kind: Kind, drawId: number) => `${kind === 'digits' ? '/admin/draws' : '/admin/kubera-draws'}/${drawId}`;
const LENGTH: Record<Kind, number> = { digits: 4, kubera: 10 };

/** "1234567890" → { A: '1', … J: '0' } for Kubera; digits stay a 4-digit string. */
function toBody(kind: Kind, value: string, officialReference?: string) {
  const reference = officialReference?.trim() ? { officialReference: officialReference.trim() } : {};
  return kind === 'digits'
    ? { winningNumber: value, ...reference }
    : { numbers: Object.fromEntries(KUBERA_POSITIONS.map((p, i) => [p, value[i]!])), ...reference };
}

/** Plan P3 / R5: where this draw's result comes from, and the number recorded for it. */
interface DrawSource {
  source: 'official' | 'random';
  officialName: string | null;
  officialUrl: string | null;
  /** owner 2026-12-14: sales close, draw time, and whether the worker declares it */
  salesCloseAt?: string;
  drawAt?: string;
  autoDeclare?: boolean;
  recorded: {
    method: 'official' | 'random';
    value: string;
    officialReference: string | null;
    recordedAt: string;
    updatedAt: string | null;
  } | null;
}

/** '1234' stays; 'A=1,B=2,…' becomes '12…' (the form's entry format). */
const entryOf = (value: string) =>
  value.includes('=')
    ? value
        .split(',')
        .map((pair) => pair.split('=')[1] ?? '')
        .join('')
    : value;

/** The drawn numbers as lottery balls. */
export function ResultBalls({ kind, result }: { kind: Kind; result: ResultView['result'] }) {
  if (kind === 'digits') return <DigitBalls value={result.winningNumber ?? ''} />;
  const balls = KUBERA_POSITIONS.map((p) => ({ label: p, n: result.numbers?.[p] ?? '?' }));
  return (
    <div className="result-balls" aria-label={`Result ${balls.map((b) => `${b.label} ${b.n}`).join(', ')}`}>
      {balls.map((b, i) => (
        <span key={`${b.label}${i}`} className="result-ball-wrap">
          <span className={`lottery-ball lottery-ball-${i % 5} result-ball`}>{b.n}</span>
          <span className="result-ball-label">{b.label}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * Owner 2026-12-09: digit result with the positions the games use. As in settlement,
 * 1D / 2D positions A, B, C and 3D are the last three digits; the first digit counts
 * only for 4D. Below the balls, the winning number of each game.
 */
function DigitBalls({ value }: { value: string }) {
  const digits = value.split('');
  const offset = Math.max(digits.length - 3, 0);
  const last3 = value.slice(-3);
  const [a = '', b = '', c = ''] = last3.split('');
  const label = (i: number) => (i < offset ? '4D only' : `1D ${'ABC'[i - offset]}`);
  const games: [string, string][] = [
    ['1D', `A ${a} · B ${b} · C ${c}`],
    ['2D', `AB ${a}${b} · BC ${b}${c} · AC ${a}${c}`],
    ['3D', last3],
    ...(digits.length >= 4 ? ([['4D', value]] as [string, string][]) : []),
  ];
  return (
    <div>
      <div className="result-balls" aria-label={`Result ${value}`}>
        {digits.map((n, i) => (
          <span key={i} className="result-ball-wrap">
            <span className={`lottery-ball lottery-ball-${i % 5} result-ball`}>{n}</span>
            <span className={`result-ball-label${i < offset ? ' muted' : ''}`}>{label(i)}</span>
          </span>
        ))}
      </div>
      {value ? (
        <div className="result-games" aria-label="Winning number of each game">
          {games.map(([game, text]) => (
            <span key={game}>
              <b>{game}</b> <span className="mono-number">{text}</span>
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function NumberEntry({
  kind,
  value,
  onChange,
  label,
}: {
  kind: Kind;
  value: string;
  onChange: (v: string) => void;
  label?: string;
}) {
  // owner 2026-12-14: Kubera labels A–J and their boxes share one 10-column grid, so each
  // letter stays over its box at every width
  return (
    <div className={kind === 'kubera' ? 'kubera-entry' : undefined}>
      {kind === 'kubera' ? (
        <div className="otp-labels" aria-hidden="true">
          {KUBERA_POSITIONS.map((p) => (
            <span key={p}>{p}</span>
          ))}
        </div>
      ) : null}
      <Input.OTP
        length={LENGTH[kind]}
        value={value}
        onChange={onChange}
        formatter={(v) => v.replace(/\D/g, '')}
        size="large"
        aria-label={label ?? (kind === 'digits' ? 'Winning number, 4 digits' : 'Winning digits for positions A to J')}
      />
    </div>
  );
}

/** Approvals plan §4 (R1): the server's pre-check of a result; publishing needs its checkId. */
interface ResultCheck {
  checkId: string;
  validUntil: string;
  value: string;
  ticketLines: number;
  customers: {
    totalWinnings: string;
    agentCommission: string;
    netToCustomers: string;
    winningLines: number;
    winningCustomers: number;
    largestWin: string;
  };
  shops: { totalWinnings: string; winningLines: number; largestLine: string };
  totalPayout: string;
}

/** owner 2026-12-09: the draw's sales so far and the share this number would pay (what-if check) */
interface SalesShare {
  sales: { customers: string; shops: string; total: string; tickets: number };
  payoutPercent: number | null;
  leftAfterPayout: string;
}

function PreviewFigures({ preview, share }: { preview: ResultCheck; share?: SalesShare }) {
  return (
    <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered className="preview-figures">
      <Descriptions.Item label="Tickets in the draw">{count(preview.ticketLines)}</Descriptions.Item>
      <Descriptions.Item label="Customers who win">{count(preview.customers.winningCustomers)}</Descriptions.Item>
      <Descriptions.Item label="Customer winnings">{money(preview.customers.totalWinnings)}</Descriptions.Item>
      <Descriptions.Item label="Agent win commission">{money(preview.customers.agentCommission)}</Descriptions.Item>
      <Descriptions.Item label="Credited to customers">{money(preview.customers.netToCustomers)}</Descriptions.Item>
      <Descriptions.Item label="Largest customer win">{money(preview.customers.largestWin)}</Descriptions.Item>
      <Descriptions.Item label="Shops pay at the counter">{money(preview.shops.totalWinnings)}</Descriptions.Item>
      <Descriptions.Item label="Winning shop tickets">{count(preview.shops.winningLines)}</Descriptions.Item>
      <Descriptions.Item label="Total payout" span={2}>
        <b>{money(preview.totalPayout)}</b>
      </Descriptions.Item>
      {share ? (
        <>
          <Descriptions.Item label="Sales so far">
            <b>{money(share.sales.total)}</b>
            <div className="muted" style={{ fontSize: 12 }}>
              Customers {money(share.sales.customers)} · shops {money(share.sales.shops)} · {count(share.sales.tickets)}{' '}
              tickets
            </div>
          </Descriptions.Item>
          <Descriptions.Item label="Payout % of sales">
            {share.payoutPercent === null ? (
              <span className="muted">No sales yet</span>
            ) : (
              <b className={share.payoutPercent > 100 ? 'bad-text' : 'good-text'}>{share.payoutPercent}%</b>
            )}
          </Descriptions.Item>
          <Descriptions.Item label="Left after payout" span={2}>
            <b className={Number(share.leftAfterPayout) < 0 ? 'bad-text' : undefined}>{money(share.leftAfterPayout)}</b>
            {Number(share.leftAfterPayout) < 0 ? <span className="muted"> (pays out more than it sold)</span> : null}
          </Descriptions.Item>
        </>
      ) : null}
    </Descriptions>
  );
}

interface WhatIf {
  ticketLines: number;
  totalWinnings: string;
  totalAgentCommission: string;
  netToCustomers: string;
  winningLines: number;
  winningUsers: number;
  largestWin: string;
  shops: { totalWinnings: string; winningLines: number; largestLine: string };
  totalPayout: string;
  sales?: SalesShare['sales'];
  payoutPercent?: number | null;
  leftAfterPayout?: string;
}

/**
 * "What if this number wins" (owner 2026-12-08): the winners and payout of any number,
 * before the draw too. Read-only; declaring still goes through the check below.
 */
function WhatIfCheck({ kind, drawId }: { kind: Kind; drawId: number }) {
  const [typed, setTyped] = useState('');
  const [asked, setAsked] = useState<string | null>(null);
  const query = asked ? (kind === 'digits' ? { winningNumber: asked } : { numbers: asked }) : undefined;
  const check = useApi<WhatIf>(asked ? `${base(kind, drawId)}/result/preview` : null, query, { retry: false });
  const w = check.data?.data;
  // the names of who would win need the results.view permission (like the Winners list)
  const { identity } = useAuth();
  const canSeeNames = can(identity, ['results.view']);
  return (
    <div className="what-if">
      <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
        Type a number to see who would win and what it would pay, at any time, before the draw too. Nothing is declared
        or saved.
      </Typography.Paragraph>
      <NumberEntry
        kind={kind}
        label="Number to check, what if it wins"
        value={typed}
        onChange={(v) => {
          setTyped(v);
          setAsked(null);
        }}
      />
      <Space style={{ marginTop: 12 }}>
        <Button
          icon={<EyeOutlined />}
          disabled={typed.length !== LENGTH[kind]}
          loading={check.isFetching}
          onClick={() => setAsked(typed)}
        >
          Check winners
        </Button>
        {asked ? (
          <Button
            onClick={() => {
              setTyped('');
              setAsked(null);
            }}
          >
            Reset
          </Button>
        ) : null}
      </Space>
      {check.error ? <ErrorAlert error={check.error} /> : null}
      {w && asked ? (
        <div style={{ marginTop: 12 }}>
          {canSeeNames ? <WhoWouldWin kind={kind} drawId={drawId} asked={asked} /> : null}
          <div className="subsection-title" style={{ marginTop: 16 }}>
            What it would pay
          </div>
          <PreviewFigures
            preview={{
              checkId: '',
              validUntil: '',
              value: asked,
              ticketLines: w.ticketLines,
              customers: {
                totalWinnings: w.totalWinnings,
                agentCommission: w.totalAgentCommission,
                netToCustomers: w.netToCustomers,
                winningLines: w.winningLines,
                winningCustomers: w.winningUsers,
                largestWin: w.largestWin,
              },
              shops: w.shops,
              totalPayout: w.totalPayout,
            }}
            share={
              w.sales
                ? { sales: w.sales, payoutPercent: w.payoutPercent ?? null, leftAfterPayout: w.leftAfterPayout ?? '0' }
                : undefined
            }
          />
        </div>
      ) : null}
    </div>
  );
}

/**
 * Owner 2026-12-14: "who would win" is its own card ABOVE the result, so it is read
 * before a number is declared (or corrected).
 */
function WhoWouldWinCard({ kind, drawId, correcting }: { kind: Kind; drawId: number; correcting?: boolean }) {
  return (
    <Card
      className="panel-card"
      variant="borderless"
      title={
        <Space>
          <TeamOutlined /> Who would win
          {correcting ? <Tag color="warning">Before correcting</Tag> : null}
        </Space>
      }
    >
      <WhatIfCheck kind={kind} drawId={drawId} />
    </Card>
  );
}

interface WouldWinAgent {
  key: string;
  agentName: string | null;
  agentCode: string | null;
  customers: number;
  shops: number;
  lines: number;
  tickets: number;
  purchased: string;
  amount: string;
}
interface WouldWinShop {
  key: string;
  shopCode: string | null;
  shopName: string | null;
  agentName: string | null;
  agentCode: string | null;
  lines: number;
  tickets: number;
  purchased: string;
  amount: string;
}
interface WouldWin {
  shopsIncluded: boolean;
  customers: { lines: number; people: number; purchased: string; amount: string };
  shops: { lines: number; shops: number; purchased: string; amount: string };
  byAgent: WouldWinAgent[];
  byShop: WouldWinShop[];
  rows: WinningTicket[];
}

const agentCell = (name: string | null, code: string | null, none: string) =>
  name ? (
    <div>
      {name}
      {code ? (
        <div className="muted" style={{ fontSize: 12 }}>
          {code}
        </div>
      ) : null}
    </div>
  ) : (
    <span className="muted">{none}</span>
  );

interface WouldWinCustomer {
  key: string;
  agentName: string | null;
  agentCode: string | null;
  customerId: number | null;
  name: string | null;
  mobile: string | null;
  lines: number;
  tickets: number;
  purchased: string;
  amount: string;
}

/** What each customer holds among the winning tickets, biggest win first. */
function customersOf(rows: WinningTicket[]): WouldWinCustomer[] {
  const map = new Map<string, WouldWinCustomer & { paise: number; paidPaise: number }>();
  for (const r of rows) {
    if (r.source !== 'customer') continue;
    const key = String(r.customerId ?? r.buyerMobile ?? r.key);
    const c = map.get(key) ?? {
      key,
      agentName: r.agentName,
      agentCode: r.agentCode,
      customerId: r.customerId,
      name: r.buyerName,
      mobile: r.buyerMobile,
      lines: 0,
      tickets: 0,
      purchased: '0.00',
      amount: '0.00',
      paise: 0,
      paidPaise: 0,
    };
    c.lines += 1;
    c.tickets += r.count;
    c.paise += Math.round(Number(r.winnings) * 100);
    c.paidPaise += Math.round(Number(r.lineTotal ?? 0) * 100);
    map.set(key, c);
  }
  return [...map.values()]
    .sort((a, b) => b.paise - a.paise)
    .map(({ paise, paidPaise, ...c }) => ({
      ...c,
      purchased: (paidPaise / 100).toFixed(2),
      amount: (paise / 100).toFixed(2),
    }));
}

const customerCell = (r: WouldWinCustomer) => (
  <div>
    <b>{r.name ?? (r.customerId ? `#${r.customerId}` : '—')}</b>
    <div className="muted" style={{ fontSize: 12 }}>
      {[r.mobile, r.customerId ? `#${r.customerId}` : null].filter(Boolean).join(' · ')}
    </div>
  </div>
);

/** Total row of a list: ticket lines, tickets, purchased, would win (after `lead` other columns). */
function wouldWinTotal(
  rows: readonly { lines: number; tickets: number; purchased: string; amount: string }[],
  lead: number,
) {
  if (!rows.length) return null;
  const sum = (of: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + of(r), 0);
  const paise = (of: (r: (typeof rows)[number]) => string) =>
    money((sum((r) => Math.round(Number(of(r)) * 100)) / 100).toFixed(2));
  return (
    <AntTable.Summary.Row>
      <AntTable.Summary.Cell index={0} colSpan={lead}>
        <b>Total</b>
      </AntTable.Summary.Cell>
      {[
        count(sum((r) => r.lines)),
        count(sum((r) => r.tickets)),
        paise((r) => r.purchased),
        paise((r) => r.amount),
      ].map((v, i) => (
        <AntTable.Summary.Cell key={i} index={lead + i} align="right">
          <b>{v}</b>
        </AntTable.Summary.Cell>
      ))}
    </AntTable.Summary.Row>
  );
}

const listPaging = (total: number) => ({
  pageSize: 10,
  showSizeChanger: true,
  pageSizeOptions: [10, 20, 50, 100],
  hideOnSinglePage: total <= 10,
  size: 'small' as const,
});

/**
 * Owner 2026-12-12: who WOULD win with the number checked — per agent, per shop and every
 * winning ticket (names, agent, shop code and bill). Read-only, like the figures above.
 */
function WhoWouldWin({ kind, drawId, asked }: { kind: Kind; drawId: number; asked: string }) {
  const query = kind === 'digits' ? { winningNumber: asked } : { numbers: asked };
  const list = useApi<WouldWin>(`${base(kind, drawId)}/result/preview/winners`, query, { retry: false });
  const [view, setView] = useState<'agents' | 'customers' | 'shops' | 'direct' | 'tickets'>('agents');
  const d = list.data?.data;
  // owner 2026-12-28: how much each customer bought of this number, with the agent
  const customers = d ? customersOf(d.rows) : [];
  // owner 2026-12-13: customers who bought without an agent, each on its own row
  const direct = customers.filter((c) => !c.agentName);
  const shown = view === 'shops' && d && !d.shopsIncluded ? 'agents' : view;
  return (
    <div className="who-would-win">
      <div className="subsection-title">Winners of this number</div>
      {list.error ? <ErrorAlert error={list.error} /> : null}
      {list.isLoading ? <Skeleton active paragraph={{ rows: 3 }} /> : null}
      {d ? (
        <>
          <div className="muted" style={{ marginBottom: 8 }}>
            {count(d.customers.people)} customer{d.customers.people === 1 ? '' : 's'} · {count(d.customers.lines)}{' '}
            ticket line{d.customers.lines === 1 ? '' : 's'} · purchased {money(d.customers.purchased)} · would win{' '}
            {money(d.customers.amount)}
            {d.shopsIncluded
              ? ` — ${count(d.shops.shops)} shop${d.shops.shops === 1 ? '' : 's'} · ${count(d.shops.lines)} ticket line${d.shops.lines === 1 ? '' : 's'} · purchased ${money(d.shops.purchased)} · would win ${money(d.shops.amount)}`
              : ' — customers only (shop tickets need the shops permission)'}
          </div>
          <Segmented
            size="small"
            style={{ marginBottom: 8 }}
            value={shown}
            onChange={(v) => setView(v as typeof view)}
            options={[
              { label: `By agent · ${count(d.byAgent.length)}`, value: 'agents' },
              { label: `By customer · ${count(customers.length)}`, value: 'customers' },
              ...(d.shopsIncluded ? [{ label: `By shop · ${count(d.byShop.length)}`, value: 'shops' }] : []),
              { label: `No agent · ${count(direct.length)}`, value: 'direct' },
              { label: `Tickets · ${count(d.rows.length)}`, value: 'tickets' },
            ]}
          />
          {shown === 'agents' ? (
            <Table<WouldWinAgent>
              size="small"
              rowKey="key"
              excel={{ name: 'Who would win - by agent' }}
              dataSource={d.byAgent}
              scroll={{ x: 'max-content' }}
              locale={{ emptyText: 'Nobody would win with this number' }}
              pagination={listPaging(d.byAgent.length)}
              summary={() => wouldWinTotal(d.byAgent, d.shopsIncluded ? 3 : 2)}
              columns={[
                {
                  title: 'Agent',
                  render: (_, r) => agentCell(r.agentName, r.agentCode, 'Admin (no agent)'),
                },
                { title: 'Customers', dataIndex: 'customers', align: 'right', render: (n: number) => count(n) },
                ...(d.shopsIncluded
                  ? [{ title: 'Shops', dataIndex: 'shops', align: 'right' as const, render: (n: number) => count(n) }]
                  : []),
                { title: 'Ticket lines', dataIndex: 'lines', align: 'right', render: (n: number) => count(n) },
                { title: 'Tickets', dataIndex: 'tickets', align: 'right', render: (n: number) => count(n) },
                {
                  title: 'Purchased',
                  dataIndex: 'purchased',
                  align: 'right',
                  render: (v: string) => money(v),
                },
                {
                  title: 'Would win',
                  dataIndex: 'amount',
                  align: 'right',
                  render: (v: string) => <b className="good-text">{money(v)}</b>,
                },
              ]}
            />
          ) : null}
          {shown === 'customers' ? (
            <Table<WouldWinCustomer>
              size="small"
              rowKey="key"
              excel={{ name: 'Who would win - by customer' }}
              dataSource={customers}
              scroll={{ x: 'max-content' }}
              locale={{ emptyText: 'No customer would win with this number' }}
              pagination={listPaging(customers.length)}
              summary={() => wouldWinTotal(customers, 2)}
              columns={[
                { title: 'Customer', render: (_, r) => customerCell(r) },
                { title: 'Agent', render: (_, r) => agentCell(r.agentName, r.agentCode, 'Admin (no agent)') },
                { title: 'Ticket lines', dataIndex: 'lines', align: 'right', render: (n: number) => count(n) },
                { title: 'Tickets', dataIndex: 'tickets', align: 'right', render: (n: number) => count(n) },
                {
                  title: 'Purchased',
                  dataIndex: 'purchased',
                  align: 'right',
                  render: (v: string) => money(v),
                },
                {
                  title: 'Would win',
                  dataIndex: 'amount',
                  align: 'right',
                  render: (v: string) => <b className="good-text">{money(v)}</b>,
                },
              ]}
            />
          ) : null}
          {shown === 'shops' ? (
            <Table<WouldWinShop>
              size="small"
              rowKey="key"
              excel={{ name: 'Who would win - by shop' }}
              dataSource={d.byShop}
              scroll={{ x: 'max-content' }}
              locale={{ emptyText: 'No shop would win with this number' }}
              pagination={listPaging(d.byShop.length)}
              summary={() => wouldWinTotal(d.byShop, 2)}
              columns={[
                {
                  title: 'Shop',
                  render: (_, r) => (
                    <div>
                      <b>{r.shopName ?? '—'}</b>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {r.shopCode}
                      </div>
                    </div>
                  ),
                },
                { title: 'Agent', render: (_, r) => agentCell(r.agentName, r.agentCode, 'No agent') },
                { title: 'Ticket lines', dataIndex: 'lines', align: 'right', render: (n: number) => count(n) },
                { title: 'Tickets', dataIndex: 'tickets', align: 'right', render: (n: number) => count(n) },
                {
                  title: 'Purchased',
                  dataIndex: 'purchased',
                  align: 'right',
                  render: (v: string) => money(v),
                },
                {
                  title: 'Would win',
                  dataIndex: 'amount',
                  align: 'right',
                  render: (v: string) => <b className="good-text">{money(v)}</b>,
                },
              ]}
            />
          ) : null}
          {shown === 'direct' ? (
            <Table<WouldWinCustomer>
              size="small"
              rowKey="key"
              excel={{ name: 'Who would win - customers without an agent' }}
              dataSource={direct}
              scroll={{ x: 'max-content' }}
              locale={{ emptyText: 'No customer without an agent would win with this number' }}
              pagination={listPaging(direct.length)}
              summary={() => wouldWinTotal(direct, 1)}
              columns={[
                {
                  title: 'Customer (no agent)',
                  render: (_, r) => customerCell(r),
                },
                { title: 'Ticket lines', dataIndex: 'lines', align: 'right', render: (n: number) => count(n) },
                { title: 'Tickets', dataIndex: 'tickets', align: 'right', render: (n: number) => count(n) },
                {
                  title: 'Purchased',
                  dataIndex: 'purchased',
                  align: 'right',
                  render: (v: string) => money(v),
                },
                {
                  title: 'Would win',
                  dataIndex: 'amount',
                  align: 'right',
                  render: (v: string) => <b className="good-text">{money(v)}</b>,
                },
              ]}
            />
          ) : null}
          {shown === 'tickets' ? (
            <Table<WinningTicket>
              size="small"
              rowKey="key"
              excel={{ name: 'Who would win - tickets' }}
              dataSource={d.rows}
              scroll={{ x: 'max-content' }}
              locale={{ emptyText: 'No ticket would win with this number' }}
              pagination={listPaging(d.rows.length)}
              columns={winnerColumns('Would win', true)}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/** Enter a number → the server checks it and shows what it pays → publish (or correct) after confirmation. */
function DeclareForm(props: {
  kind: Kind;
  drawId: number;
  mode: 'declare' | 'correct';
  drawAt: string;
  onDone: () => void;
}) {
  const { modal } = App.useApp();
  const [typed, setTyped] = useState('');
  const [reference, setReference] = useState('');
  const [preview, setPreview] = useState<ResultCheck | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const sourceView = useApi<DrawSource>(`${base(props.kind, props.drawId)}/result/source`);
  const source = sourceView.data?.data;
  // random (house game): the number declared is the one the server drew — never typed.
  // owner 2026-12-31: once declared, the super admin can correct it by hand, with a reason
  const byHand = source?.source === 'random' && props.mode === 'correct';
  const random = source?.source === 'random' && !byHand;
  const drawn = random && source?.recorded?.method === 'random' ? entryOf(source.recorded.value) : null;
  const value = random ? (drawn ?? '') : typed;
  const refresh = [
    base(props.kind, props.drawId),
    props.kind === 'digits' ? '/admin/draws' : '/admin/kubera-draws',
    '/admin/approvals',
    '/admin/dashboard',
  ];
  const submit = useApiMutation(
    (v: string) => {
      // publishing sends the pre-check's id; the server refuses a stale or different check
      const body = { ...toBody(props.kind, v, random ? undefined : reference), checkId: preview?.checkId };
      return props.mode === 'declare'
        ? post(`${base(props.kind, props.drawId)}/result`, body)
        : put(`${base(props.kind, props.drawId)}/result`, body);
    },
    { refresh, done: props.mode === 'declare' ? 'Result declared and winners paid' : 'Result corrected', quiet: true },
  );
  const drawNumber = useApiMutation(() => post(`${base(props.kind, props.drawId)}/result/random-draw`, {}), {
    refresh: [base(props.kind, props.drawId)],
    done: 'Number drawn and recorded',
    quiet: true,
  });
  const complete = value.length === LENGTH[props.kind] && (random || reference.trim().length >= 3);
  // never before sales close, and only after the draw time
  const openUntil = [props.drawAt, source?.salesCloseAt ?? ''].sort().pop()!;
  const notYet = openUntil > nowIst();
  const salesOpen = source?.salesCloseAt ? source.salesCloseAt > nowIst() : false;

  const runPreview = async () => {
    setLoading(true);
    setError(null);
    try {
      const body = { ...toBody(props.kind, value, random ? undefined : reference), action: props.mode };
      setPreview((await post(`${base(props.kind, props.drawId)}/result/check`, body)).data as ResultCheck);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  };

  const confirmAndSend = () =>
    modal.confirm({
      title: props.mode === 'declare' ? `Declare ${value}?` : `Change the result to ${value}?`,
      icon: <SafetyCertificateOutlined />,
      width: 520,
      content: (
        <div>
          {props.mode === 'correct' ? (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 12 }}
              title="The previous payout is taken back from the winners, then the new winners are paid."
            />
          ) : null}
          {preview ? <PreviewFigures preview={preview} /> : null}
          <Typography.Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0 }}>
            If you are not allowed to approve, this is sent to the super admin for approval first.
          </Typography.Paragraph>
        </div>
      ),
      okText: props.mode === 'declare' ? 'Declare result' : 'Correct result',
      okButtonProps: { danger: props.mode === 'correct' },
      onOk: async () => {
        try {
          await submit.mutateAsync(value);
          props.onDone();
        } catch (e) {
          // a stale check (tickets changed, too old) needs a new check: clear it
          setPreview(null);
          modal.error({ title: 'Not done', content: messageOf(e) });
        }
      },
    });

  return (
    <div className="declare-form">
      {notYet && props.mode === 'declare' ? (
        <Alert
          type={salesOpen ? 'warning' : 'info'}
          showIcon
          icon={<ClockCircleOutlined />}
          title={
            salesOpen
              ? `Sales are open until ${time(source!.salesCloseAt!.slice(11))}. No result can be declared before sales close.`
              : `Sales closed. The result can be declared after the draw at ${time(props.drawAt.slice(11))}.`
          }
          style={{ marginBottom: 12 }}
        />
      ) : null}
      {source?.autoDeclare && props.mode === 'declare' ? (
        <Alert
          type="success"
          showIcon
          icon={<SafetyCertificateOutlined />}
          style={{ marginBottom: 12 }}
          title={`Declared automatically at ${time(openUntil.slice(11))}`}
          description="Automatic results are on for this lottery: once sales have closed and the draw time has passed, the server draws the number and declares it within a minute. You can still declare it yourself."
        />
      ) : null}
      {!source ? (
        <Skeleton active paragraph={{ rows: 1 }} />
      ) : random ? (
        <>
          <Alert
            type="info"
            showIcon
            icon={<SafetyCertificateOutlined />}
            style={{ marginBottom: 12 }}
            title="House game: the server draws the number"
            description="The number is drawn once by the server's random generator and recorded before anyone declares. Only that number can be declared; it cannot be redrawn."
          />
          {drawn ? (
            <>
              <div className="subsection-title">Drawn number</div>
              <ResultBalls kind={props.kind} result={toBody(props.kind, drawn) as ResultView['result']} />
              <div className="muted" style={{ fontSize: 12 }}>
                Drawn {dateTime(source.recorded?.recordedAt ?? null)} · recorded, cannot be changed
              </div>
            </>
          ) : (
            <Button
              type="primary"
              icon={<SafetyCertificateOutlined />}
              disabled={notYet}
              loading={drawNumber.isPending}
              onClick={() =>
                modal.confirm({
                  title: 'Draw the number now?',
                  content: 'The server draws it once and records it. It cannot be drawn again.',
                  okText: 'Draw the number',
                  onOk: async () => {
                    try {
                      await drawNumber.mutateAsync(undefined);
                    } catch (e) {
                      modal.error({ title: 'Not drawn', content: messageOf(e) });
                    }
                  },
                })
              }
            >
              Draw the number
            </Button>
          )}
        </>
      ) : (
        <>
          {byHand ? (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 12 }}
              title="Change this result by hand"
              description="For a genuine mistake only. The number the server drew stays on record, and your name, the reason and both numbers are kept in the audit log."
            />
          ) : null}
          <NumberEntry
            kind={props.kind}
            value={typed}
            onChange={(v) => {
              setTyped(v);
              setPreview(null);
            }}
          />
          <div style={{ marginTop: 12, maxWidth: 520 }}>
            <label className="muted" style={{ fontSize: 12 }} htmlFor={`official-${props.drawId}`}>
              {byHand
                ? 'Reason for the change'
                : `Official draw this result comes from${source.officialName ? ` (${source.officialName})` : ''}`}
            </label>
            <Input
              id={`official-${props.drawId}`}
              value={reference}
              maxLength={200}
              onChange={(e) => {
                setReference(e.target.value);
                setPreview(null);
              }}
              placeholder={byHand ? 'Why the number is changed' : 'Name, number and date of the official draw'}
            />
            {source.officialUrl ? (
              <a href={source.officialUrl} target="_blank" rel="noreferrer noopener" style={{ fontSize: 12 }}>
                Published results
              </a>
            ) : null}
          </div>
        </>
      )}
      <Space style={{ marginTop: 16 }} wrap>
        <Button icon={<EyeOutlined />} onClick={runPreview} disabled={!complete} loading={loading}>
          Check result
        </Button>
        <Button
          type="primary"
          onClick={confirmAndSend}
          disabled={!complete || !preview || (notYet && props.mode === 'declare')}
        >
          {props.mode === 'declare' ? 'Declare result' : 'Correct result'}
        </Button>
      </Space>
      {error ? (
        <div style={{ marginTop: 12 }}>
          <ErrorAlert error={error} />
        </div>
      ) : null}
      {preview ? (
        <div style={{ marginTop: 16 }}>
          <div className="subsection-title">
            Check passed for {value} · publish within 10 minutes (until {time(preview.validUntil.slice(11))})
          </div>
          <PreviewFigures preview={preview} />
        </div>
      ) : null}
    </div>
  );
}

/** Result of one draw: declared (balls, payout, winners, correct / delete) or the declare form. */
/** Where the declared number came from: the official reference, or the server's recorded draw. */
function RecordedSource({ kind, drawId }: { kind: Kind; drawId: number }) {
  const view = useApi<DrawSource>(`${base(kind, drawId)}/result/source`);
  const recorded = view.data?.data.recorded;
  if (!recorded) return null;
  return (
    <div className="muted" style={{ fontSize: 12, marginBottom: 12 }}>
      <SafetyCertificateOutlined />{' '}
      {recorded.method === 'random'
        ? recorded.officialReference
          ? `Changed by hand ${dateTime(recorded.updatedAt)}: ${recorded.officialReference} · the server drew ${entryOf(recorded.value)}`
          : `Drawn by the server's random generator, ${dateTime(recorded.recordedAt)}`
        : `Official draw: ${recorded.officialReference ?? '—'}`}
    </div>
  );
}

export function ResultPanel({ kind, drawId, drawAt }: { kind: Kind; drawId: number; drawAt: string }) {
  const { modal } = App.useApp();
  const { identity } = useAuth();
  const [correcting, setCorrecting] = useState(false);
  const result = useApi<ResultView>(`${base(kind, drawId)}/result`, { limit: 1 }, { retry: false });
  const approvals = useApi<Approval[]>('/admin/approvals', {
    status: 'pending',
    type: kind === 'digits' ? 'result.declare.digits' : 'result.declare.kubera',
    limit: 100,
  });
  const remove = useApiMutation(() => del(`${base(kind, drawId)}/result`), {
    refresh: [base(kind, drawId), kind === 'digits' ? '/admin/draws' : '/admin/kubera-draws', '/admin/dashboard'],
    quiet: true,
  });
  const canDeclare = can(identity, ['results.declare']);
  const canCorrect = can(identity, ['results.correct']);
  const pending = (approvals.data?.data ?? []).find((a) => a.entity?.id === String(drawId));

  if (result.isLoading) {
    return (
      <Card className="panel-card" variant="borderless" title="Result">
        <Skeleton active />
      </Card>
    );
  }
  const notDeclared = result.error instanceof ApiError && result.error.status === 404;
  if (result.error && !notDeclared) return <ErrorAlert error={result.error} />;
  const view = result.data?.data;

  if (notDeclared || !view) {
    return (
      <>
        <WhoWouldWinCard kind={kind} drawId={drawId} />
        <Card className="panel-card" variant="borderless" title="Result">
          {pending ? (
            <Alert
              type="warning"
              showIcon
              icon={<SafetyCertificateOutlined />}
              style={{ marginBottom: 16 }}
              title={`Waiting for super admin approval: ${pending.payload.winningNumber ?? Object.values(pending.payload.numbers ?? {}).join('')}`}
              description={`Asked ${dateTime(pending.requestedAt)}. It is declared and paid when approved.`}
            />
          ) : null}
          {canDeclare && !pending ? (
            <DeclareForm
              kind={kind}
              drawId={drawId}
              mode="declare"
              drawAt={drawAt}
              onDone={() => void result.refetch()}
            />
          ) : !pending ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No result has been declared for this draw" />
          ) : null}
        </Card>
      </>
    );
  }

  const s = view.settlement;
  return (
    <>
      {correcting ? <WhoWouldWinCard kind={kind} drawId={drawId} correcting /> : null}
      <Card
        className="panel-card"
        variant="borderless"
        title={
          <Space>
            Result{' '}
            <Tag icon={<CheckCircleFilled />} color="success">
              Declared
            </Tag>
          </Space>
        }
        extra={
          canCorrect ? (
            <Space>
              <Button icon={<EditOutlined />} onClick={() => setCorrecting((c) => !c)}>
                {correcting ? 'Cancel' : 'Correct'}
              </Button>
              <Button
                danger
                icon={<DeleteOutlined />}
                onClick={() =>
                  modal.confirm({
                    title: 'Delete this result?',
                    content:
                      'Every payout of this result is taken back from the winners. The draw goes back to "result due".',
                    okText: 'Delete result',
                    okButtonProps: { danger: true },
                    onOk: async () => {
                      try {
                        await remove.mutateAsync(undefined);
                      } catch (e) {
                        modal.error({ title: 'Not deleted', content: messageOf(e) });
                      }
                    },
                  })
                }
              >
                Delete
              </Button>
            </Space>
          ) : null
        }
      >
        <ResultBalls kind={kind} result={view.result} />
        <RecordedSource kind={kind} drawId={drawId} />
        {correcting ? (
          <div className="subsection">
            <div className="subsection-title">Correct the result</div>
            <DeclareForm
              kind={kind}
              drawId={drawId}
              mode="correct"
              drawAt={drawAt}
              onDone={() => setCorrecting(false)}
            />
          </div>
        ) : null}
        {s ? (
          <div className="result-stats">
            <div>
              <span>Paid in winnings</span>
              <b>{money(s.totalWinnings)}</b>
            </div>
            <div>
              <span>Agent win commission</span>
              <b>{money(s.totalAgentCommission)}</b>
            </div>
            <div>
              <span>Winning tickets</span>
              <b>{count(s.winningLines)}</b>
            </div>
            <div>
              <span>Customers who won</span>
              <b>{count(s.winningUsers)}</b>
            </div>
          </div>
        ) : (
          <Alert
            type="info"
            showIcon
            title="This result was declared in the old system; its payout record is not available here."
          />
        )}
        <div className="subsection">
          <div className="subsection-title">
            Winners {s ? <span className="muted">· paid {dateTime(s.settledAt)}</span> : null}
          </div>
          <DrawWinners kind={kind} drawId={drawId} />
        </div>
      </Card>
    </>
  );
}

/** The columns of a winning-ticket list (the Winners list, and "who would win"). */
const winnerColumns = (wonTitle: string, withPurchased = false): TableColumnsType<WinningTicket> => [
  {
    title: 'Won by',
    render: (_, r) => (
      <div style={{ minWidth: 150 }}>
        <Tag color={r.source === 'shop' ? 'purple' : 'blue'}>{r.source === 'shop' ? 'Shop' : 'Customer'}</Tag>
        <b>{r.buyerName ?? (r.customerId ? `#${r.customerId}` : '—')}</b>
        <div className="muted" style={{ fontSize: 12 }}>
          {r.source === 'shop'
            ? [r.shopCode, r.billNo ? `bill ${r.billNo}` : null].filter(Boolean).join(' · ')
            : [r.buyerMobile, r.customerId ? `#${r.customerId}` : null].filter(Boolean).join(' · ')}
        </div>
      </div>
    ),
  },
  {
    title: 'Agent',
    render: (_, r) =>
      r.agentName ? (
        <div>
          {r.agentName}
          {r.agentCode ? (
            <div className="muted" style={{ fontSize: 12 }}>
              {r.agentCode}
            </div>
          ) : null}
        </div>
      ) : (
        <span className="muted">{r.source === 'shop' ? 'No agent' : 'Admin (no agent)'}</span>
      ),
  },
  {
    title: 'Ticket',
    render: (_, r) => (
      <div className="nowrap">
        {r.gameType ? <Tag>{r.gameType}</Tag> : null}
        {r.position ? <span className="muted">{r.position} </span> : null}
        <span className="mono-number">{r.number}</span>
        {r.tierName ? (
          <div className="muted" style={{ fontSize: 12 }}>
            {r.tierName}
          </div>
        ) : null}
      </div>
    ),
  },
  { title: 'Tickets', dataIndex: 'count', align: 'right', render: (n: number) => count(n) },
  // owner 2026-12-13: what was paid for the ticket line (who would win only)
  ...(withPurchased
    ? [
        {
          title: 'Purchased',
          dataIndex: 'lineTotal',
          align: 'right' as const,
          render: (v: string | undefined) => (v === undefined ? '—' : money(v)),
        },
      ]
    : []),
  {
    title: wonTitle,
    dataIndex: 'winnings',
    align: 'right',
    render: (v: string) => <b className="good-text">{money(v)}</b>,
  },
];

/** One winning ticket line: a customer's (with the agent) or a shop's (code, bill, agent). */
interface WinningTicket {
  key: string;
  source: 'customer' | 'shop';
  buyerName: string | null;
  buyerMobile: string | null;
  customerId: number | null;
  shopCode: string | null;
  billNo: string | null;
  agentName: string | null;
  agentCode: string | null;
  gameType: string | null;
  tierName: string | null;
  position: string;
  number: string;
  count: number;
  lineTotal?: string;
  winnings: string;
}
interface WinnersList {
  rows: WinningTicket[];
  parts: { customers: number; shops: number; shopsIncluded: boolean };
}

/**
 * Owner 2026-12-09: who won, clearly: each winning ticket says whether it is a customer's
 * (and through which agent) or a shop's (shop code, bill and the shop's agent).
 */
function DrawWinners({ kind, drawId }: { kind: Kind; drawId: number }) {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const list = useApi<WinnersList>(`${base(kind, drawId)}/winners`, { page, limit }, { placeholderData: (p) => p });
  const data = list.data?.data;
  const total = (list.data?.meta?.total as number | undefined) ?? data?.rows.length ?? 0;
  return (
    <>
      {data ? (
        <div className="muted" style={{ marginBottom: 8 }}>
          {count(total)} winning ticket line{total === 1 ? '' : 's'}
          {data.parts.shopsIncluded
            ? ` · ${count(data.parts.customers)} customer · ${count(data.parts.shops)} shop`
            : ' · customers only (shop tickets need the shops permission)'}
        </div>
      ) : null}
      {list.error ? <ErrorAlert error={list.error} /> : null}
      <Table<WinningTicket>
        size="small"
        rowKey="key"
        loading={list.isFetching}
        excel={{ source: { path: `${base(kind, drawId)}/winners`, select: 'rows' } }}
        dataSource={data?.rows ?? []}
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: 'No winning tickets' }}
        pagination={{
          current: page,
          pageSize: limit,
          total,
          showSizeChanger: true,
          pageSizeOptions: [10, 20, 50, 100],
          hideOnSinglePage: total <= 10,
          size: 'small',
          onChange: (p, l) => {
            setPage(p);
            setLimit(l);
          },
        }}
        columns={winnerColumns('Won')}
      />
    </>
  );
}
