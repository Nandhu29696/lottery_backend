import { CheckCircleFilled, ExclamationCircleFilled, InfoCircleFilled } from '@ant-design/icons';
import { Alert, Card, DatePicker, Segmented, Select, Space, Tooltip } from 'antd';
import { Table } from '../../components/ExcelTable';
import dayjs, { type Dayjs } from 'dayjs';
import { useMemo, useState, type ReactNode } from 'react';
import { useApi } from '../../api/hooks';
import { fromDate, PageHeader } from '../../components/common';
import { ErrorAlert } from '../../components/ErrorAlert';
import { count, date, money, todayRange } from '../../lib/format';
import { paybackPercent, type PaybackGame, type PaybackStatus } from '../../lib/payback';
import { PaybackSettingCard } from '../approvals/ApprovalsPages';
import { STATUS } from '../../theme';
import { clientPaging } from '../../components/paging';

/*
 * Plan P2 (CUSTOMER_AGENT_SHOP_PLAN.md §5.2): R4 actual payback and profit of
 * declared draws, and R2 the review of every prize table with proposed prizes.
 */

type Group = 'day' | 'game' | 'lottery' | 'agent';

interface Figures {
  tickets: number;
  sales: string;
  winnings: string;
  commission: string;
  profit: string;
  paybackPercent: number | null;
  commissionPercent: number | null;
  marginPercent: number | null;
  target: number;
  aboveTarget: boolean;
}
interface Actual {
  from: string;
  to: string;
  target: number;
  totals: Figures;
  pendingSales: string;
  rows: (Figures & { key: string; label: string })[];
}

const pct = (v: number | null) => (v === null ? '—' : `${v}%`);

/**
 * Payback of one row: a thin bar on a shared scale with a marker at the target.
 * One measure, one neutral hue; above / under the target is told by the icon and
 * label next to it, exact figures in the tooltip and the table columns.
 */
function PaybackBar({ value, target, scale }: { value: number | null; target: number; scale: number }) {
  if (value === null) return <span className="muted">—</span>;
  const width = Math.min(100, (value / scale) * 100);
  const mark = Math.min(100, (target / scale) * 100);
  const above = value > target;
  return (
    <Tooltip title={`Paid back ${value}% of sales as winnings (target ${target}%)`}>
      <div className="flex items-center gap-3" style={{ minWidth: 220 }}>
        <div
          className="relative h-2 flex-1 rounded"
          style={{ background: '#eef1f5' }}
          role="img"
          aria-label={`Payback ${value}%, target ${target}%`}
        >
          <div className="absolute inset-y-0 left-0 rounded" style={{ width: `${width}%`, background: '#64748b' }} />
          <div
            className="absolute"
            style={{ left: `${mark}%`, top: -4, bottom: -4, width: 2, background: '#0f172a', borderRadius: 1 }}
          />
        </div>
        <span className="flex w-24 items-center gap-1 text-[13px]">
          {above ? (
            <ExclamationCircleFilled style={{ color: STATUS.critical }} />
          ) : (
            <CheckCircleFilled style={{ color: STATUS.good }} />
          )}
          <b className="tabular">{value}%</b>
          <span className="muted text-xs">{above ? 'above' : 'ok'}</span>
        </span>
      </div>
    </Tooltip>
  );
}

const GROUP_TITLE: Record<Group, string> = { day: 'Draw date', game: 'Game', lottery: 'Lottery', agent: 'Agent' };

/** R4: what the draws actually paid back, and the profit after agent commission. */
export function PaybackPage() {
  const [range, setRange] = useState<[Dayjs, Dayjs]>(todayRange);
  const [group, setGroup] = useState<Group>('game');
  const report = useApi<Actual>(
    '/admin/payback/actual',
    { from: fromDate(range[0]), to: fromDate(range[1]), group },
    { placeholderData: (p) => p },
  );
  const data = report.data?.data;
  const t = data?.totals;
  const scale = useMemo(() => Math.max(100, ...(data?.rows ?? []).map((r) => r.paybackPercent ?? 0)), [data?.rows]);

  return (
    <>
      <PageHeader description="Of every rupee customers spent on draws that have a result, how much went back as winnings, what agents earned, and what the company kept. The target is set in the prize tables." />
      <PaybackSettingCard />
      <Card className="panel-card" variant="borderless">
        <Space wrap style={{ marginBottom: 16 }}>
          <DatePicker.RangePicker
            value={range}
            format="DD-MM-YYYY"
            allowClear={false}
            onChange={(v) => v && v[0] && v[1] && setRange([v[0], v[1]])}
            presets={[
              { label: 'Today', value: todayRange() },
              { label: 'Last 7 days', value: [dayjs().subtract(6, 'day'), dayjs()] },
              { label: 'Last 30 days', value: [dayjs().subtract(29, 'day'), dayjs()] },
              { label: 'Last 90 days', value: [dayjs().subtract(89, 'day'), dayjs()] },
              { label: 'This year', value: [dayjs().startOf('year'), dayjs()] },
            ]}
          />
          <Segmented
            value={group}
            onChange={(v) => setGroup(v as Group)}
            options={[
              { label: 'By game', value: 'game' },
              { label: 'By lottery', value: 'lottery' },
              { label: 'By agent', value: 'agent' },
              { label: 'By day', value: 'day' },
            ]}
          />
        </Space>
        {report.error ? <ErrorAlert error={report.error} /> : null}
        {t ? (
          <>
            <div className="result-stats" style={{ marginBottom: 12 }}>
              <div>
                <span>Sales</span>
                <b>{money(t.sales)}</b>
              </div>
              <div>
                <span>Paid back as winnings</span>
                <b>
                  {money(t.winnings)} <span className="muted text-sm font-medium">· {pct(t.paybackPercent)}</span>
                </b>
              </div>
              <div>
                <span>Agent commission</span>
                <b>
                  {money(t.commission)} <span className="muted text-sm font-medium">· {pct(t.commissionPercent)}</span>
                </b>
              </div>
              <div>
                <span>Profit</span>
                <b>
                  {money(t.profit)} <span className="muted text-sm font-medium">· {pct(t.marginPercent)}</span>
                </b>
              </div>
            </div>
            {t.paybackPercent !== null ? (
              <Alert
                showIcon
                type={t.aboveTarget ? 'warning' : 'success'}
                style={{ marginBottom: 12 }}
                title={
                  t.aboveTarget
                    ? `Paid back ${t.paybackPercent}% — above the ${t.target}% target in this period.`
                    : `Paid back ${t.paybackPercent}% — within the ${t.target}% target in this period.`
                }
                description="Single draws swing above and below the average; the target holds over many draws. Review the prize tables if a game stays above it."
              />
            ) : null}
            {Number(data?.pendingSales) > 0 ? (
              <p className="muted" style={{ marginBottom: 12 }}>
                <InfoCircleFilled /> {money(data?.pendingSales)} of tickets for draws still waiting for a result are not
                included.
              </p>
            ) : null}
          </>
        ) : null}
        <Table<Actual['rows'][number]>
          rowKey="key"
          size="middle"
          scroll={{ x: 'max-content' }}
          loading={report.isFetching}
          dataSource={data?.rows ?? []}
          pagination={clientPaging}
          locale={{ emptyText: 'No draws with a result in these dates' }}
          columns={[
            {
              title: GROUP_TITLE[group],
              dataIndex: 'label',
              render: (v: string) => (group === 'day' ? date(v) : v),
            },
            { title: 'Tickets', dataIndex: 'tickets', align: 'right', render: (n: number) => count(n) },
            {
              title: 'Sales',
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
              title: `Payback (target ${data?.target ?? 70}%)`,
              render: (_, r) => <PaybackBar value={r.paybackPercent} target={r.target} scale={scale} />,
            },
            {
              title: 'Commission',
              dataIndex: 'commission',
              align: 'right',
              render: (v: string) => <span className="tabular">{money(v)}</span>,
            },
            {
              title: 'Profit',
              dataIndex: 'profit',
              align: 'right',
              render: (v: string) => <b className="tabular">{money(v)}</b>,
            },
            { title: 'Margin', dataIndex: 'marginPercent', align: 'right', render: (v: number | null) => pct(v) },
          ]}
        />
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ R2 review

interface GameCheck {
  path: string;
  game: PaybackGame;
  label: string;
  price: string;
  prizes: string[];
  payback: number | null;
  target: number;
  status: PaybackStatus | null;
  suggestedPrizes: string[] | null;
  prizeSource: 'own' | 'admin';
  suggestedPrice: string | null;
}
interface Review {
  targets: Record<PaybackGame, number>;
  summary: { tables: number; games: number; above: number; onTarget: number; below: number };
  rows: {
    owner: { agentId: number; name: string };
    kind: 'digits' | 'kubera';
    tableId: number;
    subCategoryId: number;
    lottery: string | null;
    games: GameCheck[];
  }[];
}
type ReviewLine = GameCheck & { key: string; owner: string; ownerId: number; lottery: string };

const rupees = (v: string) => (v === '' ? '—' : `₹${Number(v).toLocaleString('en-IN')}`);

const STATUS_VIEW: Record<PaybackStatus, { label: string; icon: ReactNode }> = {
  above: { label: 'Above', icon: <ExclamationCircleFilled style={{ color: STATUS.critical }} /> },
  on_target: { label: 'On target', icon: <CheckCircleFilled style={{ color: STATUS.good }} /> },
  below: { label: 'Below', icon: <InfoCircleFilled style={{ color: STATUS.neutral }} /> },
};

/** R2: every prize table with its payback and the prizes that fit the target (for the owner to approve). */
export function PrizeReviewPage() {
  const review = useApi<Review>('/admin/payback/review');
  const [status, setStatus] = useState<PaybackStatus | 'all'>('above');
  const [owner, setOwner] = useState<number | undefined>();
  const data = review.data?.data;
  const lines: ReviewLine[] = useMemo(
    () =>
      (data?.rows ?? []).flatMap((r) =>
        r.games
          .filter((g) => g.payback !== null)
          .map((g) => ({
            ...g,
            key: `${r.kind}-${r.tableId}-${g.path}`,
            owner: r.owner.name,
            ownerId: r.owner.agentId,
            lottery: r.lottery ?? `#${r.subCategoryId}`,
          })),
      ),
    [data],
  );
  const owners = [...new Map(lines.map((l) => [l.ownerId, l.owner])).entries()];
  const shown = lines.filter(
    (l) => (status === 'all' || l.status === status) && (owner === undefined || l.ownerId === owner),
  );
  const s = data?.summary;

  return (
    <>
      <PageHeader description="Every prize table — admin defaults and each agent — with the share of sales it pays back on average, and prizes that bring it to the target with the same ticket price. Nothing changes here: approved values are entered in Ticket prices and Kubera prices." />
      <Card className="panel-card" variant="borderless">
        {review.error ? <ErrorAlert error={review.error} /> : null}
        {s ? (
          <div className="result-stats" style={{ marginBottom: 16 }}>
            <div>
              <span>Games checked</span>
              <b>{count(s.games)}</b>
            </div>
            <div>
              <span>Above the target</span>
              <b>{count(s.above)}</b>
            </div>
            <div>
              <span>On target (within 5 points)</span>
              <b>{count(s.onTarget)}</b>
            </div>
            <div>
              <span>Further below</span>
              <b>{count(s.below)}</b>
            </div>
          </div>
        ) : null}
        <Space wrap style={{ marginBottom: 16 }}>
          <Segmented
            value={status}
            onChange={(v) => setStatus(v as PaybackStatus | 'all')}
            options={[
              { label: 'Above', value: 'above' },
              { label: 'On target', value: 'on_target' },
              { label: 'Below', value: 'below' },
              { label: 'All', value: 'all' },
            ]}
          />
          <Select
            allowClear
            placeholder="All owners"
            value={owner}
            onChange={setOwner}
            style={{ width: 220 }}
            options={owners.map(([id, name]) => ({ value: id, label: name }))}
          />
        </Space>
        <Table<ReviewLine>
          rowKey="key"
          size="middle"
          scroll={{ x: 'max-content' }}
          loading={review.isLoading}
          dataSource={shown}
          pagination={clientPaging}
          locale={{ emptyText: 'No prize tables in this view' }}
          columns={[
            { title: 'Owner', dataIndex: 'owner' },
            { title: 'Lottery', dataIndex: 'lottery' },
            { title: 'Game', dataIndex: 'label' },
            { title: 'Price', dataIndex: 'price', align: 'right', render: rupees },
            {
              title: 'Prizes paid',
              render: (_, l) => (
                <span>
                  {l.prizes.map(rupees).join(' / ')}
                  {l.prizeSource === 'admin' ? (
                    <Tooltip title="This agent's customers are paid the admin prize for this game; only the agent's price is theirs.">
                      <span className="muted text-xs"> · admin prize</span>
                    </Tooltip>
                  ) : null}
                </span>
              ),
            },
            {
              title: 'Payback',
              align: 'right',
              render: (_, l) => (
                <span className="inline-flex items-center gap-1.5">
                  {l.status ? STATUS_VIEW[l.status].icon : null}
                  <b className="tabular">{pct(l.payback)}</b>
                  <span className="muted text-xs">{l.status ? STATUS_VIEW[l.status].label : ''}</span>
                </span>
              ),
            },
            {
              title: `Proposal for ${data?.targets['1D'] ?? 70}%`,
              render: (_, l) =>
                l.suggestedPrizes ? (
                  <b>Prizes {l.suggestedPrizes.map(rupees).join(' / ')}</b>
                ) : l.suggestedPrice ? (
                  <b>Price {rupees(l.suggestedPrice)}</b>
                ) : (
                  <span className="muted">—</span>
                ),
            },
            {
              title: 'Payback after',
              align: 'right',
              render: (_, l) =>
                l.suggestedPrizes
                  ? pct(paybackPercent(l.game, l.price, l.suggestedPrizes))
                  : l.suggestedPrice
                    ? pct(paybackPercent(l.game, l.suggestedPrice, l.prizes))
                    : '—',
            },
          ]}
        />
        <p className="muted" style={{ marginTop: 12, fontSize: 12 }}>
          Prize order: 1D, 2D and Kubera one prize; 3D ABC / BC / C; 4D ABCD / BCD / CD / D. Payback assumes every
          result is equally likely; 3D / 4D pay only the highest matching tier.
        </p>
      </Card>
    </>
  );
}
