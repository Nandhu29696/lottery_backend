import { DeleteOutlined, DownloadOutlined, LockOutlined, TrophyOutlined } from '@ant-design/icons';
import {
  App,
  Button,
  Card,
  Empty,
  Form,
  Input,
  InputNumber,
  Segmented,
  Select,
  Space,
  Statistic,
  Tag,
  Tooltip,
} from 'antd';
import { Table } from '../../components/ExcelTable';
import { useMemo, useState } from 'react';
import { download } from '../../api/client';
import { put, useApi, useApiMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { ErrorAlert } from '../../components/ErrorAlert';
import { useConfirm } from '../../components/useConfirm';
import { messageOf } from '../../lib/errors';
import { count, money } from '../../lib/format';
import type { GameType } from '../games/GameTypesPage';
import { clientPaging } from '../../components/paging';

// ------------------------------------------------------------------ digits

interface DigitLine {
  number: string;
  position: string;
  typeId: number | null;
  typeName: string | null;
  count: number;
  customerCount: number;
  shopCount: number;
  /** tickets kept per number; null = the lottery uses no holds */
  hold: number | null;
  held: number | null;
  /** sold − hold (HOLD_PLAN.md H1) */
  extra: number | null;
}

interface HoldRule {
  id: number | null;
  position: string;
  typeId: number | null;
  typeName: string | null;
  count: number;
}

interface DigitBidding {
  holdsEnabled: boolean;
  lines: DigitLine[];
  holds: HoldRule[];
  totalTickets: number;
  totalExtra: number | null;
}

interface CheckWinning {
  number: string;
  total: string;
  held: string;
  extra: string;
  customers: string;
  shops: string;
  games: {
    game: string;
    typeId: number | null;
    typeName: string | null;
    winningTickets: number;
    total: string;
    held: string;
    extra: string;
  }[];
}

const POSITIONS = ['A', 'B', 'C', 'AB', 'BC', 'AC', 'ABC', 'ABCD'] as const;

/**
 * What was played on a digit draw (PHP "View Ticket" / bidding), customer and shop tickets,
 * with the hold and the extra per number (HOLD_PLAN.md: Kerala and Dear lotteries).
 */
export function DigitBiddingCard({ drawId, subCategoryId }: { drawId: number; subCategoryId: number }) {
  const { identity } = useAuth();
  const { message } = App.useApp();
  const canHold = can(identity, ['holds.manage']);
  const [position, setPosition] = useState<string>('all');
  const [onlyExtra, setOnlyExtra] = useState(false);
  const bidding = useApi<DigitBidding>(`/admin/draws/${drawId}/bidding`);
  const types = useApi<GameType[]>(canHold ? '/admin/game-types' : null, { subCategoryId });
  const confirm = useConfirm();
  const refresh = [`/admin/draws/${drawId}/bidding`, `/admin/draws/${drawId}/check-winning`];
  const hold = useApiMutation(
    (v: { position: string; typeId: number | null; count: number }) => put(`/admin/draws/${drawId}/holds`, v),
    { refresh, done: 'Hold saved' },
  );
  const [form] = Form.useForm<{ position: string; typeId?: number; count: number }>();
  const holdPosition = Form.useWatch('position', form);
  const typeName = new Map((types.data?.data ?? []).map((t) => [t.id, t.name]));
  const data = bidding.data?.data;
  const holdsOn = Boolean(data?.holdsEnabled);

  const lines = useMemo(
    () =>
      [...(bidding.data?.data.lines ?? [])]
        .filter((l) => position === 'all' || l.position === position)
        .filter((l) => !onlyExtra || (l.extra ?? 0) > 0)
        .sort((a, b) => (b.extra ?? 0) - (a.extra ?? 0) || b.count - a.count),
    [bidding.data, position, onlyExtra],
  );
  if (bidding.error) return <ErrorAlert error={bidding.error} />;
  const tierOptions = (types.data?.data ?? [])
    .filter((t) =>
      holdPosition === 'ABCD' ? t.gameType === '4D' : holdPosition === 'ABC' ? t.gameType === '3D' : false,
    )
    .map((t) => ({ value: t.id, label: t.name }));
  const tierLabel = (h: HoldRule) =>
    h.typeId
      ? ` · ${h.typeName ?? typeName.get(h.typeId) ?? `tier ${h.typeId}`}`
      : h.position.length > 2
        ? ' · every tier'
        : '';

  return (
    <Card
      className="panel-card"
      variant="borderless"
      title={`Bidding · ${count(data?.totalTickets ?? 0)} tickets${holdsOn ? ` · ${count(data?.totalExtra ?? 0)} extra` : ''}`}
      extra={
        <Space wrap>
          <Segmented
            size="small"
            value={position}
            onChange={(v) => setPosition(String(v))}
            options={[{ label: 'All', value: 'all' }, ...POSITIONS.map((p) => ({ label: p, value: p }))]}
          />
          <BiddingCsvButton path={`/admin/draws/${drawId}/bidding.csv`} drawId={drawId} />
          {holdsOn ? (
            <>
              <Segmented
                size="small"
                value={onlyExtra ? 'extra' : 'all'}
                onChange={(v) => setOnlyExtra(v === 'extra')}
                options={[
                  { label: 'All numbers', value: 'all' },
                  { label: 'Extra only', value: 'extra' },
                ]}
              />
              <Button
                size="small"
                icon={<DownloadOutlined />}
                onClick={() =>
                  download(`/admin/draws/${drawId}/extra-tickets.csv`, undefined, `extra_tickets_${drawId}.csv`).catch(
                    (e: unknown) => message.error(messageOf(e)),
                  )
                }
              >
                Extra tickets
              </Button>
            </>
          ) : null}
        </Space>
      }
    >
      <CheckWinningRow drawId={drawId} holdsOn={holdsOn} />

      <Table
        size="small"
        loading={bidding.isLoading}
        rowKey={(l) => `${l.position}-${l.number}-${l.typeId ?? 0}`}
        dataSource={lines}
        pagination={{ ...clientPaging, size: 'small' }}
        locale={{ emptyText: onlyExtra ? 'No number is above its hold' : 'No tickets on this draw' }}
        columns={[
          { title: 'Number', dataIndex: 'number', render: (n: string) => <span className="mono-number">{n}</span> },
          { title: 'Position', dataIndex: 'position', render: (p: string) => <Tag>{p}</Tag> },
          { title: 'Tier', dataIndex: 'typeName', render: (t: string | null) => t ?? <span className="muted">—</span> },
          {
            title: 'Sold',
            dataIndex: 'count',
            align: 'right',
            render: (n: number, l: DigitLine) => (
              <Tooltip title={`Customers ${count(l.customerCount)} · Shops ${count(l.shopCount)}`}>
                <span className="tabular">{count(n)}</span>
              </Tooltip>
            ),
          },
          ...(holdsOn
            ? [
                {
                  title: 'Hold',
                  dataIndex: 'hold',
                  align: 'right' as const,
                  render: (n: number | null) => <span className="tabular muted">{n === null ? '—' : count(n)}</span>,
                },
                {
                  title: 'Extra',
                  dataIndex: 'extra',
                  align: 'right' as const,
                  render: (n: number | null) =>
                    n ? <b className="tabular">{count(n)}</b> : <span className="muted">Nil</span>,
                },
              ]
            : []),
        ]}
      />

      <div className="subsection">
        <div className="subsection-title">
          <LockOutlined /> Holds per number
        </div>
        {!holdsOn ? (
          <div className="muted" style={{ fontSize: 13 }}>
            Holds are used only on the Kerala and Dear lotteries.
          </div>
        ) : (
          <>
            <Space wrap>
              {(data?.holds ?? []).length === 0 ? (
                <span className="muted" style={{ fontSize: 13 }}>
                  No hold entered on this draw: nothing is extra.
                </span>
              ) : null}
              {(data?.holds ?? []).map((h) => (
                <Tag
                  key={`h-${h.id}`}
                  color="blue"
                  closable={canHold}
                  closeIcon={<DeleteOutlined />}
                  onClose={(e) => {
                    e.preventDefault();
                    confirm({
                      title: `Remove the hold on ${h.position}${tierLabel(h)}?`,
                      content: 'Nothing on this position is extra any more.',
                      okText: 'Remove',
                      action: () => hold.mutateAsync({ position: h.position, typeId: h.typeId, count: 0 }),
                      done: 'Hold removed',
                    });
                  }}
                >
                  {h.position}
                  {tierLabel(h)} · {count(h.count)}
                </Tag>
              ))}
            </Space>
            {canHold ? (
              <Form
                form={form}
                layout="inline"
                style={{ marginTop: 12, rowGap: 8 }}
                initialValues={{ position: 'A' }}
                onFinish={(v) => hold.mutate({ position: v.position, typeId: v.typeId ?? null, count: v.count })}
              >
                <Form.Item name="position">
                  <Select
                    style={{ width: 96 }}
                    options={POSITIONS.map((p) => ({ value: p, label: p }))}
                    aria-label="Position"
                  />
                </Form.Item>
                {tierOptions.length ? (
                  <Form.Item name="typeId">
                    <Select
                      style={{ width: 160 }}
                      allowClear
                      placeholder="Every tier"
                      options={tierOptions}
                      aria-label="Tier"
                    />
                  </Form.Item>
                ) : null}
                <Form.Item name="count" rules={[{ required: true }]}>
                  <InputNumber min={0} style={{ width: 150 }} placeholder="Per number" aria-label="Tickets to hold" />
                </Form.Item>
                <Button htmlType="submit" loading={hold.isPending}>
                  Hold for this draw
                </Button>
              </Form>
            ) : null}
          </>
        )}
      </div>
    </Card>
  );
}

/** PHP "Check Winning": what the draw would pay if this number won, split into held and extra. */
function CheckWinningRow({ drawId, holdsOn }: { drawId: number; holdsOn: boolean }) {
  const [text, setText] = useState('');
  const [number, setNumber] = useState<string | null>(null);
  const check = useApi<CheckWinning>(number ? `/admin/draws/${drawId}/check-winning` : null, { number: number ?? '' });
  const result = check.data?.data;
  return (
    <div style={{ marginBottom: 16 }}>
      <Space wrap>
        <Input
          value={text}
          maxLength={4}
          inputMode="numeric"
          style={{ width: 180 }}
          placeholder="4-digit winning number"
          aria-label="Winning number to check"
          onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, 4))}
          onPressEnter={() => text.length === 4 && setNumber(text)}
        />
        <Button
          icon={<TrophyOutlined />}
          disabled={text.length !== 4}
          loading={check.isFetching}
          onClick={() => setNumber(text)}
        >
          Check winning
        </Button>
        {number ? (
          <Button
            onClick={() => {
              setText('');
              setNumber(null);
            }}
          >
            Reset
          </Button>
        ) : null}
      </Space>
      {check.error ? <ErrorAlert error={check.error} /> : null}
      {result ? (
        <div style={{ marginTop: 12 }}>
          <Space size="large" wrap>
            <Statistic title={`Total winning · ${result.number}`} value={money(result.total)} />
            {holdsOn ? <Statistic title="On held tickets" value={money(result.held)} /> : null}
            {holdsOn ? <Statistic title="On extra tickets" value={money(result.extra)} /> : null}
            <Statistic title="Customers" value={money(result.customers)} />
            <Statistic title="Shops" value={money(result.shops)} />
          </Space>
          {result.games.length ? (
            <Table
              size="small"
              style={{ marginTop: 8 }}
              pagination={false}
              rowKey={(g) => `${g.game}-${g.typeId ?? 0}`}
              dataSource={result.games}
              columns={[
                {
                  title: 'Game',
                  dataIndex: 'game',
                  render: (g: string, r) => `${g}${r.typeName ? ` · ${r.typeName}` : ''}`,
                },
                { title: 'Winning tickets', dataIndex: 'winningTickets', align: 'right', render: count },
                { title: 'Winning', dataIndex: 'total', align: 'right', render: money },
                ...(holdsOn
                  ? [
                      { title: 'Held', dataIndex: 'held', align: 'right' as const, render: money },
                      { title: 'Extra', dataIndex: 'extra', align: 'right' as const, render: money },
                    ]
                  : []),
              ]}
            />
          ) : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No ticket wins with this number" />
          )}
        </div>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------ Kubera

interface KuberaBidding {
  lines: { position: string; number: string; count: number; amount: string }[];
  totalTickets: number;
}

/** The bidding of a draw as the PHP CSV (bidding_<lottery>_<date>_<time>.csv, owner 2026-12-14). */
function BiddingCsvButton({ path, drawId }: { path: string; drawId: number }) {
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="small"
      icon={<DownloadOutlined />}
      loading={busy}
      onClick={() => {
        setBusy(true);
        download(path, undefined, `bidding_${drawId}.csv`)
          .catch((e: unknown) => message.error(messageOf(e)))
          .finally(() => setBusy(false));
      }}
    >
      CSV
    </Button>
  );
}

export const KUBERA_POSITIONS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'] as const;

/** Sequential blue ramp (dataviz reference, light→dark); white text from step 400 up. */
const RAMP = ['#cde2fb', '#9ec5f4', '#6da7ec', '#3987e5', '#256abf', '#184f95'];

/** Kubera bidding as a heat grid: positions A–J × numbers 0–9, the count printed in every cell. */
export function KuberaBiddingCard({ drawId }: { drawId: number }) {
  const bidding = useApi<KuberaBidding>(`/admin/kubera-draws/${drawId}/bidding`);
  const [view, setView] = useState<'grid' | 'table'>('grid');
  if (bidding.error) return <ErrorAlert error={bidding.error} />;
  const data = bidding.data?.data;
  const cell = new Map((data?.lines ?? []).map((l) => [`${l.position}${l.number}`, l]));
  const max = Math.max(0, ...(data?.lines ?? []).map((l) => l.count));
  const step = (n: number) =>
    n <= 0 || max <= 0 ? -1 : Math.min(RAMP.length - 1, Math.floor((n / max) * RAMP.length - 1e-9));

  return (
    <Card
      className="panel-card"
      variant="borderless"
      title={`Bidding · ${count(data?.totalTickets ?? 0)} tickets`}
      extra={
        <Space wrap>
          <Segmented
            size="small"
            value={view}
            onChange={(v) => setView(v as 'grid' | 'table')}
            options={[
              { label: 'Grid', value: 'grid' },
              { label: 'Table', value: 'table' },
            ]}
          />
          <BiddingCsvButton path={`/admin/kubera-draws/${drawId}/bidding.csv`} drawId={drawId} />
        </Space>
      }
    >
      {!data ? null : data.lines.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No tickets on this draw" />
      ) : view === 'grid' ? (
        <>
          <div className="heat-grid" role="table" aria-label="Tickets per position and number">
            <div role="row" className="heat-row">
              <span className="heat-head" />
              {Array.from({ length: 10 }, (_, n) => (
                <span key={n} role="columnheader" className="heat-head">
                  {n}
                </span>
              ))}
            </div>
            {KUBERA_POSITIONS.map((p) => (
              <div role="row" className="heat-row" key={p}>
                <span role="rowheader" className="heat-head">
                  {p}
                </span>
                {Array.from({ length: 10 }, (_, n) => {
                  const line = cell.get(`${p}${n}`);
                  const s = step(line?.count ?? 0);
                  return (
                    <span
                      key={n}
                      role="cell"
                      className="heat-cell tabular"
                      title={line ? `${p}${n}: ${line.count} tickets, ${money(line.amount)}` : `${p}${n}: no tickets`}
                      style={{ background: s < 0 ? undefined : RAMP[s], color: s >= 3 ? '#fff' : undefined }}
                    >
                      {line ? line.count : ''}
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="chart-legend" style={{ marginTop: 10 }}>
            <span>Fewer</span>
            {RAMP.map((c) => (
              <span key={c} className="key-swatch" style={{ background: c, marginRight: 0 }} />
            ))}
            <span>More tickets</span>
          </div>
        </>
      ) : (
        <Table
          size="small"
          rowKey={(l) => `${l.position}${l.number}`}
          dataSource={[...data.lines].sort((a, b) => b.count - a.count)}
          pagination={{ ...clientPaging, size: 'small' }}
          columns={[
            { title: 'Position', dataIndex: 'position' },
            { title: 'Number', dataIndex: 'number', render: (n: string) => <span className="mono-number">{n}</span> },
            {
              title: 'Tickets',
              dataIndex: 'count',
              align: 'right',
              render: (n: number) => <b className="tabular">{count(n)}</b>,
            },
            { title: 'Sales', dataIndex: 'amount', align: 'right', render: money },
          ]}
        />
      )}
    </Card>
  );
}
