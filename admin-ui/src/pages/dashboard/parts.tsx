import {
  CheckCircleFilled,
  ClockCircleOutlined,
  ExclamationCircleFilled,
  PauseCircleFilled,
  PlayCircleFilled,
} from '@ant-design/icons';
import { Button, Card, Segmented } from 'antd';
import { Table } from '../../components/ExcelTable';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { ColumnTrendChart } from '../../components/charts/ColumnTrendChart';
import { count, dayMonth, money, moneyCompact } from '../../lib/format';
import { STATUS, VIZ } from '../../theme';
import type { DrawStatus, Trend } from './types';

// ------------------------------------------------------------------ stat tile

/** label · value (auto-compact) · sub-line; whole tile opens its screen when `to` is set. */
export function StatTile(props: {
  label: string;
  value: string;
  sub?: ReactNode;
  icon: ReactNode;
  tone?: 'navy' | 'gold';
  to?: string;
  title?: string;
}) {
  const navigate = useNavigate();
  const link = props.to;
  return (
    <div
      className={`panel-card stat-tile${link ? ' is-link' : ''}`}
      role={link ? 'link' : undefined}
      tabIndex={link ? 0 : undefined}
      title={props.title}
      onClick={link ? () => navigate(link) : undefined}
      onKeyDown={link ? (e) => e.key === 'Enter' && navigate(link) : undefined}
    >
      <div className="stat-tile-head">
        <span className="stat-tile-label">{props.label}</span>
        <span className={`stat-tile-icon${props.tone === 'gold' ? ' tone-gold' : ''}`}>{props.icon}</span>
      </div>
      <div className="stat-tile-value">{props.value}</div>
      {props.sub ? <div className="stat-tile-sub">{props.sub}</div> : null}
    </div>
  );
}

// ------------------------------------------------------------------ draw status

const STATUS_VIEW: Record<DrawStatus, { label: string; color: string; bg: string; icon: ReactNode }> = {
  upcoming: { label: 'Upcoming', color: STATUS.neutral, bg: '#f1f3f8', icon: <ClockCircleOutlined /> },
  open: { label: 'Selling', color: STATUS.good, bg: '#e8f6e8', icon: <PlayCircleFilled /> },
  closed: { label: 'Sales closed', color: STATUS.warning, bg: '#fff5dc', icon: <PauseCircleFilled /> },
  awaiting_result: { label: 'Result due', color: STATUS.critical, bg: '#fdeaea', icon: <ExclamationCircleFilled /> },
  declared: { label: 'Declared', color: STATUS.neutral, bg: '#f1f3f8', icon: <CheckCircleFilled /> },
};

/** Status = icon + label + reserved status colour (never colour alone). */
export function DrawStatusBadge({ status }: { status: DrawStatus }) {
  const view = STATUS_VIEW[status];
  return (
    <span className="status-badge" style={{ ['--status' as string]: view.color, ['--status-bg' as string]: view.bg }}>
      {view.icon}
      {view.label}
    </span>
  );
}

// ------------------------------------------------------------------ sales share

/** Tall segmented bar: share of digit vs Kubera sales in the period (legend names the parts). */
export function SalesMix({ digits, kubera }: { digits: number; kubera: number }) {
  const total = digits + kubera;
  if (!(total > 0)) return null;
  const parts = [
    { key: 'digits', label: 'Digit games', value: digits, color: VIZ.digits },
    { key: 'kubera', label: 'Kubera', value: kubera, color: VIZ.kubera },
  ].filter((p) => p.value > 0);
  return (
    <div>
      <div
        className="mix-bar"
        role="img"
        aria-label={parts.map((p) => `${p.label} ${Math.round((p.value / total) * 100)}%`).join(', ')}
      >
        {parts.map((p) => {
          const share = Math.round((p.value / total) * 100);
          return (
            <div
              key={p.key}
              className="mix-part"
              style={{ flex: `${p.value} 1 0`, background: p.color }}
              title={`${p.label}: ${money(p.value.toFixed(2))} (${share}%)`}
            >
              {share >= 12 ? `${share}%` : ''}
            </div>
          );
        })}
      </div>
      <div className="chart-legend" style={{ marginTop: 8 }}>
        {parts.map((p) => (
          <span key={p.key}>
            <span className="key-swatch" style={{ background: p.color }} />
            {p.label} · {moneyCompact(p.value)}
          </span>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ trend card

export type TrendMeasure = 'sales' | 'winnings' | 'tickets';

/**
 * Daily trend, one measure per chart (never two scales on one plot): sales and
 * tickets as stacked digit / Kubera columns, winnings as one series (the period
 * total is in the title row — a single series needs no legend). Table view one
 * click away keeps every value reachable without the tooltip.
 */
export function TrendCard({ trend, measure, title }: { trend: Trend; measure: TrendMeasure; title: string }) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const labels = trend.points.map((p) => p.date);
  const sales = measure !== 'tickets'; // ₹ measures (sales, winnings)
  const num = (v: string | undefined) => Number(v ?? 0);
  const stacks =
    measure === 'winnings'
      ? [{ key: 'winnings', label: 'Winnings', color: VIZ.winnings, values: trend.points.map((p) => num(p.winnings)) }]
      : [
          {
            key: 'digits',
            label: 'Digit games',
            color: VIZ.digits,
            values: trend.points.map((p) => (sales ? num(p.digitsSales) : p.digitsTickets)),
          },
          {
            key: 'kubera',
            label: 'Kubera',
            color: VIZ.kubera,
            values: trend.points.map((p) => (sales ? num(p.kuberaSales) : p.kuberaTickets)),
          },
        ];
  const empty = stacks.every((s) => s.values.every((v) => v === 0));
  const fmt = sales ? (v: number) => money(v.toFixed(2)) : (v: number) => count(v);
  const tick = sales ? (v: number) => moneyCompact(v) : (v: number) => count(v);
  const noun = measure === 'winnings' ? 'winnings' : sales ? 'sales' : 'tickets';
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

  return (
    <Card
      className="panel-card"
      variant="borderless"
      title={title}
      extra={
        <Segmented
          size="small"
          value={view}
          onChange={(v) => setView(v as 'chart' | 'table')}
          options={[
            { label: 'Chart', value: 'chart' },
            { label: 'Table', value: 'table' },
          ]}
        />
      }
    >
      {empty ? (
        <div className="muted" style={{ padding: '56px 0', textAlign: 'center' }}>
          No {noun} between {dayMonth(trend.from)} and {dayMonth(trend.to)}. Choose a longer period above.
        </div>
      ) : view === 'chart' ? (
        <>
          <div className="chart-legend" style={{ marginBottom: 8 }}>
            {stacks.length === 1 ? (
              <span>
                Total in the period · <b>{moneyCompact(sum(stacks[0]!.values))}</b>
              </span>
            ) : null}
            {(stacks.length > 1 ? stacks : []).map((s) => (
              <span key={s.key}>
                <span className="key-swatch" style={{ background: s.color }} />
                {s.label} · {sales ? moneyCompact(sum(s.values)) : count(sum(s.values))}
              </span>
            ))}
          </div>
          <ColumnTrendChart
            labels={labels}
            formatLabel={dayMonth}
            stacks={stacks}
            formatValue={fmt}
            formatTick={tick}
            totalLabel={measure === 'tickets' ? 'Total tickets' : 'Total sales'}
            title={`${title}, ${dayMonth(trend.from)} to ${dayMonth(trend.to)}`}
          />
          {measure === 'sales' ? (
            <div style={{ marginTop: 16 }}>
              <SalesMix digits={sum(stacks[0]!.values)} kubera={sum(stacks[1]!.values)} />
            </div>
          ) : null}
        </>
      ) : (
        <Table
          size="small"
          rowKey="date"
          pagination={false}
          scroll={{ y: 320 }}
          dataSource={[...trend.points].reverse()}
          columns={[
            { title: 'Draw date', className: 'nowrap', dataIndex: 'date', render: (d: string) => dayMonth(d) },
            ...(sales
              ? [
                  { title: 'Digit sales', dataIndex: 'digitsSales', align: 'right' as const, render: money },
                  { title: 'Kubera sales', dataIndex: 'kuberaSales', align: 'right' as const, render: money },
                  { title: 'Winnings', dataIndex: 'winnings', align: 'right' as const, render: money },
                ]
              : []),
            { title: 'Digit tickets', dataIndex: 'digitsTickets', align: 'right' as const, render: count },
            { title: 'Kubera tickets', dataIndex: 'kuberaTickets', align: 'right' as const, render: count },
          ]}
        />
      )}
    </Card>
  );
}

/** "Open the screen" link button for card headers. */
export function CardLink({ to, children }: { to: string; children: ReactNode }) {
  const navigate = useNavigate();
  return (
    <Button type="link" size="small" onClick={() => navigate(to)} style={{ paddingInline: 0 }}>
      {children}
    </Button>
  );
}
