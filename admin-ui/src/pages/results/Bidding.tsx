import { DeleteOutlined, LockOutlined } from '@ant-design/icons';
import { Button, Card, Empty, Form, InputNumber, Segmented, Select, Space, Table, Tag } from 'antd';
import { useMemo, useState } from 'react';
import { put, useApi, useApiMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { ErrorAlert } from '../../components/ErrorAlert';
import { useConfirm } from '../../components/useConfirm';
import { count, money } from '../../lib/format';
import type { GameType } from '../games/GameTypesPage';

// ------------------------------------------------------------------ digits

interface DigitBidding {
  lines: { number: string; position: string; typeId: number | null; typeName: string | null; count: number }[];
  holds: { id: number; position: string; typeId: number | null; count: number }[];
  totalTickets: number;
}

const POSITIONS = ['A', 'B', 'C', 'AB', 'BC', 'AC', 'ABC', 'ABCD'] as const;

/** What was played on a digit draw (PHP "View Ticket") and the holds on it. */
export function DigitBiddingCard({ drawId, subCategoryId }: { drawId: number; subCategoryId: number }) {
  const { identity } = useAuth();
  const canHold = can(identity, ['holds.manage']);
  const [position, setPosition] = useState<string>('all');
  const bidding = useApi<DigitBidding>(`/admin/draws/${drawId}/bidding`);
  const types = useApi<GameType[]>(canHold ? '/admin/game-types' : null, { subCategoryId });
  const confirm = useConfirm();
  const hold = useApiMutation(
    (v: { position: string; typeId: number | null; count: number }) => put(`/admin/draws/${drawId}/holds`, v),
    { refresh: [`/admin/draws/${drawId}/bidding`], done: 'Hold saved' },
  );
  const [form] = Form.useForm<{ position: string; typeId?: number; count: number }>();
  const holdPosition = Form.useWatch('position', form);
  const typeName = new Map((types.data?.data ?? []).map((t) => [t.id, t.name]));

  const lines = useMemo(
    () =>
      [...(bidding.data?.data.lines ?? [])]
        .filter((l) => position === 'all' || l.position === position)
        .sort((a, b) => b.count - a.count),
    [bidding.data, position],
  );
  if (bidding.error) return <ErrorAlert error={bidding.error} />;
  const data = bidding.data?.data;
  const tierOptions = (types.data?.data ?? [])
    .filter((t) =>
      holdPosition === 'ABCD' ? t.gameType === '4D' : holdPosition === 'ABC' ? t.gameType === '3D' : false,
    )
    .map((t) => ({ value: t.id, label: t.name }));

  return (
    <Card
      className="panel-card"
      variant="borderless"
      title={`Bidding · ${count(data?.totalTickets ?? 0)} tickets`}
      extra={
        <Segmented
          size="small"
          value={position}
          onChange={(v) => setPosition(String(v))}
          options={[{ label: 'All', value: 'all' }, ...POSITIONS.map((p) => ({ label: p, value: p }))]}
        />
      }
    >
      <Table
        size="small"
        loading={bidding.isLoading}
        rowKey={(l) => `${l.position}-${l.number}-${l.typeId ?? 0}`}
        dataSource={lines}
        pagination={{ pageSize: 10, hideOnSinglePage: true, size: 'small' }}
        locale={{ emptyText: 'No tickets on this draw' }}
        columns={[
          { title: 'Number', dataIndex: 'number', render: (n: string) => <span className="mono-number">{n}</span> },
          { title: 'Position', dataIndex: 'position', render: (p: string) => <Tag>{p}</Tag> },
          { title: 'Tier', dataIndex: 'typeName', render: (t: string | null) => t ?? <span className="muted">—</span> },
          {
            title: 'Tickets',
            dataIndex: 'count',
            align: 'right',
            render: (n: number) => <b className="tabular">{count(n)}</b>,
          },
        ]}
      />

      <div className="subsection">
        <div className="subsection-title">
          <LockOutlined /> Holds
        </div>
        {(data?.holds ?? []).length === 0 ? (
          <div className="muted" style={{ fontSize: 13 }}>
            No tickets are held on this draw.
          </div>
        ) : (
          <Space wrap>
            {(data?.holds ?? []).map((h) => (
              <Tag
                key={h.id}
                closable={canHold}
                closeIcon={<DeleteOutlined />}
                onClose={(e) => {
                  e.preventDefault();
                  confirm({
                    title: `Remove the hold on ${h.position}${h.typeId ? ` (${typeName.get(h.typeId) ?? `tier ${h.typeId}`})` : ''}?`,
                    content: 'The held tickets count again.',
                    okText: 'Remove',
                    action: () => hold.mutateAsync({ position: h.position, typeId: h.typeId, count: 0 }),
                    done: 'Hold removed',
                  });
                }}
              >
                {h.position}
                {h.typeId ? ` · ${typeName.get(h.typeId) ?? `tier ${h.typeId}`}` : ''} · {count(h.count)} held
              </Tag>
            ))}
          </Space>
        )}
        {canHold ? (
          <Form
            form={form}
            layout="inline"
            style={{ marginTop: 12, rowGap: 8 }}
            initialValues={{ position: 'A', count: 1 }}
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
                  placeholder="Any tier"
                  options={tierOptions}
                  aria-label="Tier"
                />
              </Form.Item>
            ) : null}
            <Form.Item name="count" rules={[{ required: true }]}>
              <InputNumber min={0} style={{ width: 130 }} placeholder="Tickets" aria-label="Tickets to hold" />
            </Form.Item>
            <Button htmlType="submit" loading={hold.isPending}>
              Set hold
            </Button>
          </Form>
        ) : null}
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ Kubera

interface KuberaBidding {
  lines: { position: string; number: string; count: number; amount: string }[];
  totalTickets: number;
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
        <Segmented
          size="small"
          value={view}
          onChange={(v) => setView(v as 'grid' | 'table')}
          options={[
            { label: 'Grid', value: 'grid' },
            { label: 'Table', value: 'table' },
          ]}
        />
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
          pagination={{ pageSize: 10, hideOnSinglePage: true, size: 'small' }}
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
