import { DownloadOutlined, LockOutlined } from '@ant-design/icons';
import { App, Button, Card, Empty, Form, InputNumber, Segmented, Select, Space, Table, Tag } from 'antd';
import { useState } from 'react';
import { download } from '../../api/client';
import { put, useApi, useApiMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { FormModal, PageHeader } from '../../components/common';
import { ErrorAlert } from '../../components/ErrorAlert';
import { messageOf } from '../../lib/errors';
import { count, date, time } from '../../lib/format';
import { clientPaging } from '../../components/paging';

/**
 * HOLD_PLAN.md: the old shop admin's "Hold Tickets" page. No date to pick — a lottery opens
 * on its current draw (the next one today, else the latest); recent draws can be chosen.
 * Each column has the hold entered by the admin ("Hold - N") and a Hold button; there is no
 * default hold. Cells show the tickets kept per number (or the extra / sold), "Nil" when the
 * number was not played on that position.
 */

interface HoldSection {
  game: '1D' | '2D' | '3D' | '4D';
  typeId: number | null;
  typeName: string | null;
  positions: string[];
  holds: Record<string, number | null>;
  rows: {
    number: string;
    held: Record<string, number | null>;
    sold: Record<string, number | null>;
    extra: Record<string, number | null>;
  }[];
}

interface HoldTickets {
  lotteries: { subCategoryId: number; lottery: string }[];
  draws: { id: number; drawDate: string; drawTime: string; drawn: boolean }[];
  draw: { id: number; subCategoryId: number; lottery: string; drawDate: string; drawTime: string } | null;
  sections: HoldSection[];
  totalTickets?: number;
  totalExtra?: number;
}

type View = 'held' | 'extra' | 'sold';

export function HoldTicketsPage() {
  const { identity } = useAuth();
  const { message } = App.useApp();
  const canHold = can(identity, ['holds.manage']);
  const [lottery, setLottery] = useState<number | undefined>();
  const [drawId, setDrawId] = useState<number | undefined>();
  const [view, setView] = useState<View>('held');
  const [editing, setEditing] = useState<{ position: string; section: HoldSection } | null>(null);
  const data = useApi<HoldTickets>(
    '/admin/hold-tickets',
    { subCategoryId: lottery, drawId },
    { placeholderData: (p) => p },
  );
  const hold = useApiMutation(
    (v: { position: string; typeId: number | null; count: number }) => put(`/admin/draws/${draw!.id}/holds`, v),
    { refresh: ['/admin/hold-tickets', '/admin/draws/'], done: (r) => (r.status === 200 ? 'Hold saved' : 'Saved') },
  );
  const result = data.data?.data;
  const draw = result?.draw ?? null;
  const save = (file: 'hold-tickets' | 'extra-tickets', fallback: string) =>
    download(`/admin/draws/${draw!.id}/${file}.csv`, undefined, fallback).catch((e: unknown) =>
      message.error(messageOf(e)),
    );
  const sections = result?.sections ?? [];
  const withTickets = sections.filter((s) => s.rows.length);
  const empty = sections.filter((s) => !s.rows.length);

  return (
    <>
      <PageHeader description="Tickets kept per number on Kerala and Dear draws. Enter a hold on a column with its Hold button: of each number, the first tickets sold up to the hold are kept, the rest is extra. A column without a hold has no extra." />
      <Card className="panel-card" variant="borderless" style={{ marginBottom: 16 }}>
        <Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 600 }}>
              Hold Tickets{draw ? ` – ${draw.lottery} – ${date(draw.drawDate)} ${time(draw.drawTime)}` : ''}
            </div>
            {draw ? (
              <div className="muted" style={{ fontSize: 13 }}>
                {count(result?.totalTickets ?? 0)} tickets sold · {count(result?.totalExtra ?? 0)} extra
              </div>
            ) : null}
          </div>
          <Space wrap>
            <Select
              style={{ width: 170 }}
              aria-label="Lottery"
              value={draw?.subCategoryId ?? lottery}
              options={(result?.lotteries ?? []).map((l) => ({ value: l.subCategoryId, label: l.lottery }))}
              onChange={(v: number) => {
                setLottery(v);
                setDrawId(undefined);
              }}
            />
            <Select
              style={{ width: 210 }}
              aria-label="Draw"
              value={draw?.id}
              placeholder="Draw"
              options={(result?.draws ?? []).map((d) => ({
                value: d.id,
                label: `${date(d.drawDate)} ${time(d.drawTime)}${d.drawn ? '' : ' · open'}`,
              }))}
              onChange={(v: number) => setDrawId(v)}
            />
            <Button
              type="primary"
              icon={<DownloadOutlined />}
              disabled={!draw}
              onClick={() => save('hold-tickets', 'hold_tickets.csv')}
            >
              Hold Tickets
            </Button>
            <Button
              icon={<DownloadOutlined />}
              disabled={!draw}
              onClick={() => save('extra-tickets', 'extra_tickets.csv')}
              style={draw ? { background: '#16a34a', borderColor: '#16a34a', color: '#fff' } : undefined}
            >
              Extra Tickets
            </Button>
          </Space>
        </Space>
        <div style={{ marginTop: 12 }}>
          <Segmented
            value={view}
            onChange={(v) => setView(v as View)}
            options={[
              { value: 'held', label: 'Held' },
              { value: 'extra', label: 'Extra' },
              { value: 'sold', label: 'Sold' },
            ]}
          />
        </div>
      </Card>

      {data.error ? <ErrorAlert error={data.error} /> : null}
      {result && !draw ? (
        <Card className="panel-card" variant="borderless">
          <Empty description="No recent draw for this lottery" />
        </Card>
      ) : null}

      {withTickets.map((s) => (
        <SectionTable
          key={`${s.game}-${s.typeId ?? 0}`}
          section={s}
          view={view}
          canHold={canHold && Boolean(draw)}
          loading={data.isFetching}
          onHold={(position) => setEditing({ position, section: s })}
        />
      ))}

      {draw && empty.length ? (
        <Card className="panel-card" variant="borderless" title="No tickets yet" style={{ marginBottom: 16 }}>
          <Space direction="vertical" style={{ width: '100%' }}>
            {empty.map((s) => (
              <Space key={`${s.game}-${s.typeId ?? 0}`} wrap>
                <b style={{ minWidth: 160, display: 'inline-block' }}>{sectionTitle(s)}</b>
                {s.positions.map((p) => (
                  <Space key={p} size={4}>
                    <Tag>
                      {p} · Hold – {s.holds[p] ?? 0}
                    </Tag>
                    {canHold ? (
                      <Button size="small" onClick={() => setEditing({ position: p, section: s })}>
                        Hold
                      </Button>
                    ) : null}
                  </Space>
                ))}
              </Space>
            ))}
          </Space>
        </Card>
      ) : null}

      <FormModal<{ count: number }>
        open={editing !== null}
        title={editing ? `Hold ${sectionTitle(editing.section)} · ${editing.position}` : ''}
        okText="Save hold"
        initialValues={editing ? { count: editing.section.holds[editing.position] ?? 0 } : undefined}
        onClose={() => setEditing(null)}
        onSubmit={(v) =>
          hold.mutateAsync({ position: editing!.position, typeId: editing!.section.typeId, count: v.count })
        }
      >
        {() => (
          <Form.Item
            name="count"
            label="Tickets kept per number"
            extra="0 removes the hold (nothing on this column is extra)."
            rules={[{ required: true }]}
          >
            <InputNumber min={0} style={{ width: 200 }} autoFocus />
          </Form.Item>
        )}
      </FormModal>
    </>
  );
}

const sectionTitle = (s: HoldSection) => `${s.game} - Hold Numbers${s.typeName ? ` - ${s.typeName}` : ''}`;

function SectionTable({
  section,
  view,
  canHold,
  loading,
  onHold,
}: {
  section: HoldSection;
  view: View;
  canHold: boolean;
  loading: boolean;
  onHold: (position: string) => void;
}) {
  const rows = view === 'extra' ? section.rows.filter((r) => section.positions.some((p) => r.extra[p])) : section.rows;
  return (
    <Card
      className="panel-card"
      variant="borderless"
      title={
        <span>
          <LockOutlined /> {sectionTitle(section)}
        </span>
      }
      style={{ marginBottom: 16 }}
    >
      <Table
        size="small"
        bordered
        loading={loading}
        rowKey="number"
        dataSource={rows}
        pagination={{ ...clientPaging, size: 'small' }}
        locale={{ emptyText: view === 'extra' ? 'Nothing is extra' : 'No tickets' }}
        columns={[
          {
            title: 'Bidding Number',
            dataIndex: 'number',
            render: (n: string) => <span className="mono-number">{n}</span>,
          },
          ...section.positions.map((p) => ({
            key: p,
            title: (
              <Space style={{ width: '100%', justifyContent: 'space-between' }}>
                <span>
                  {p}-Count (Hold - {section.holds[p] ?? 0})
                </span>
                {canHold ? (
                  <Button size="small" onClick={() => onHold(p)}>
                    Hold
                  </Button>
                ) : null}
              </Space>
            ),
            align: 'right' as const,
            render: (_: unknown, r: HoldSection['rows'][number]) => {
              const value = r[view][p];
              if (value === null || value === undefined) return <span className="muted">Nil</span>;
              return view === 'extra' && value > 0 ? <b className="tabular">{count(value)}</b> : count(value);
            },
          })),
        ]}
      />
    </Card>
  );
}
