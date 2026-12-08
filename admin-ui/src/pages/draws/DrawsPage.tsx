import {
  CheckCircleFilled,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ThunderboltOutlined,
  TrophyOutlined,
} from '@ant-design/icons';
import { Button, Card, Col, DatePicker, Form, Row, Space, Tag, Tooltip } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { del, patch, post, useApiMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import {
  BrandSelect,
  FormModal,
  PageHeader,
  TimeField,
  fromDate,
  fromTime,
  toDate,
  toTime,
} from '../../components/common';
import { DataTable } from '../../components/DataTable';
import { useConfirm } from '../../components/useConfirm';
import { count, date, time } from '../../lib/format';

export interface DrawRow {
  id: number;
  subCategoryId: number;
  subCategoryName: string;
  drawDate: string;
  startTime: string;
  endTime: string;
  drawTime: string;
  resultDeclared: boolean;
  ticketsSold: number;
}

type Kind = 'digits' | 'kubera';
const BASE: Record<Kind, string> = { digits: '/admin/draws', kubera: '/admin/kubera-draws' };

interface DrawForm {
  subCategoryId: number;
  drawDate: Dayjs;
  startTime: Dayjs;
  endTime: Dayjs;
  drawTime: Dayjs;
}

/** Digit or Kubera draws: list by date range and lottery; create, move or delete (only while nothing depends on them). */
export function DrawsPage({ kind }: { kind: Kind }) {
  const { identity } = useAuth();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const manage = can(identity, ['schedule.manage']);
  const results = can(identity, ['results.view', 'results.declare']);
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().subtract(3, 'day'), dayjs().add(3, 'day')]);
  const [brand, setBrand] = useState(0);
  const [editing, setEditing] = useState<DrawRow | 'new' | null>(null);
  const [generating, setGenerating] = useState(false);
  const refresh = [BASE[kind]];

  const save = useApiMutation(
    (v: { id?: number; body: Record<string, unknown> }) =>
      v.id ? patch(`${BASE[kind]}/${v.id}`, v.body) : post(BASE[kind], v.body),
    { refresh, done: 'Draw saved', quiet: true },
  );
  const remove = useApiMutation((id: number) => del(`${BASE[kind]}/${id}`), { refresh, quiet: true });
  const generate = useApiMutation(
    (v: { date: string; subCategoryId?: number }) => post('/admin/kubera-draws/generate', v),
    {
      refresh,
      quiet: true,
      done: (r) => {
        const rows = (r.data as { results: { created: number; skipped: boolean }[] }).results;
        const created = rows.reduce((n, x) => n + x.created, 0);
        return created ? `${created} draws created` : 'That day already has its draws';
      },
    },
  );

  return (
    <>
      <PageHeader
        description={
          kind === 'digits'
            ? 'Draws are created every day from the draw times. A draw can be moved while it has no result, and deleted while it has no tickets.'
            : 'Each Kubera day has 21 draws. Create a whole day at once; a draw can be moved or deleted while nothing depends on it.'
        }
        actions={
          manage ? (
            kind === 'digits' ? (
              <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing('new')}>
                New draw
              </Button>
            ) : (
              <Button type="primary" icon={<ThunderboltOutlined />} onClick={() => setGenerating(true)}>
                Create a day’s draws
              </Button>
            )
          ) : null
        }
      />
      <Card className="panel-card" variant="borderless">
        <Space wrap style={{ marginBottom: 16 }}>
          <DatePicker.RangePicker
            value={range}
            format="DD-MM-YYYY"
            allowClear={false}
            onChange={(v) => v && v[0] && v[1] && setRange([v[0], v[1]])}
            presets={[
              { label: 'Today', value: [dayjs(), dayjs()] },
              { label: 'This week', value: [dayjs().startOf('week'), dayjs().endOf('week')] },
              { label: 'Last 30 days', value: [dayjs().subtract(29, 'day'), dayjs()] },
            ]}
          />
          <BrandSelect kind={kind} allowAll value={brand} onChange={setBrand} style={{ width: 240 }} />
        </Space>
        <DataTable<DrawRow>
          path={BASE[kind]}
          rowKey="id"
          query={{ from: fromDate(range[0]), to: fromDate(range[1]), subCategoryId: brand || undefined }}
          emptyText={
            kind === 'digits'
              ? 'No draws in these dates. Draws are created every day from the draw times — or add one with “New draw”.'
              : 'No Kubera draws in these dates. Use “Create a day’s draws”.'
          }
          columns={[
            { title: 'Date', className: 'nowrap', dataIndex: 'drawDate', render: date },
            {
              title: 'Draw',
              className: 'nowrap',
              dataIndex: 'drawTime',
              render: (t: string) => <b className="tabular">{time(t)}</b>,
            },
            { title: 'Lottery', dataIndex: 'subCategoryName' },
            {
              title: 'Sales',
              render: (_, r) => (
                <span className="muted tabular">
                  {time(r.startTime)} – {time(r.endTime)}
                </span>
              ),
            },
            {
              title: 'Tickets',
              dataIndex: 'ticketsSold',
              align: 'right',
              render: (n: number) => <span className="tabular">{count(n)}</span>,
            },
            {
              title: 'Result',
              dataIndex: 'resultDeclared',
              render: (d: boolean) =>
                d ? (
                  <Tag icon={<CheckCircleFilled />} color="success">
                    Declared
                  </Tag>
                ) : (
                  <Tag>Not yet</Tag>
                ),
            },
            {
              title: '',
              className: 'nowrap',
              align: 'right',
              render: (_, row) => (
                <Space size={2}>
                  {results ? (
                    <Tooltip title="Bidding and result">
                      <Button
                        type="text"
                        icon={<TrophyOutlined />}
                        aria-label="Bidding and result"
                        onClick={() => navigate(`/results/${kind}?date=${row.drawDate}&draw=${row.id}`)}
                      />
                    </Tooltip>
                  ) : null}
                  {manage ? (
                    <>
                      <Tooltip title={row.resultDeclared ? 'Has a result — cannot be moved' : 'Move'}>
                        <Button
                          type="text"
                          icon={<EditOutlined />}
                          disabled={row.resultDeclared}
                          aria-label="Move draw"
                          onClick={() => setEditing(row)}
                        />
                      </Tooltip>
                      <Tooltip
                        title={
                          row.ticketsSold || row.resultDeclared
                            ? 'Has tickets or a result — cannot be deleted'
                            : 'Delete'
                        }
                      >
                        <Tooltip title={'Delete draw'}>
                          <Button
                            type="text"
                            danger
                            icon={<DeleteOutlined />}
                            disabled={row.ticketsSold > 0 || row.resultDeclared}
                            aria-label="Delete draw"
                            onClick={() =>
                              confirm({
                                title: `Delete the ${time(row.drawTime)} draw of ${date(row.drawDate)}?`,
                                content: `${row.subCategoryName}. This cannot be undone.`,
                                okText: 'Delete',
                                danger: true,
                                done: 'Draw deleted',
                                action: () => remove.mutateAsync(row.id),
                              })
                            }
                          />
                        </Tooltip>
                      </Tooltip>
                    </>
                  ) : null}
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <FormModal<DrawForm>
        open={editing !== null}
        title={editing === 'new' ? 'New draw' : 'Move draw'}
        initialValues={
          editing && editing !== 'new'
            ? {
                subCategoryId: editing.subCategoryId,
                drawDate: toDate(editing.drawDate)!,
                startTime: toTime(editing.startTime)!,
                endTime: toTime(editing.endTime)!,
                drawTime: toTime(editing.drawTime)!,
              }
            : { drawDate: dayjs(), subCategoryId: brand || undefined }
        }
        onClose={() => setEditing(null)}
        onSubmit={(v) =>
          save.mutateAsync({
            id: editing && editing !== 'new' ? editing.id : undefined,
            body: {
              ...(editing === 'new' ? { subCategoryId: v.subCategoryId } : {}),
              drawDate: fromDate(v.drawDate),
              startTime: fromTime(v.startTime),
              endTime: fromTime(v.endTime),
              drawTime: fromTime(v.drawTime),
            },
          })
        }
      >
        {() => (
          <>
            <Form.Item name="subCategoryId" label="Lottery" rules={[{ required: true, message: 'Choose a lottery' }]}>
              <BrandSelect kind={kind} disabled={editing !== 'new'} />
            </Form.Item>
            <Form.Item name="drawDate" label="Date" rules={[{ required: true }]}>
              <DatePicker style={{ width: '100%' }} format="DD-MM-YYYY" />
            </Form.Item>
            <Row gutter={12}>
              <Col span={8}>
                <Form.Item name="startTime" label="Sales open" rules={[{ required: true }]}>
                  <TimeField />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item name="endTime" label="Sales close" rules={[{ required: true }]}>
                  <TimeField />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item name="drawTime" label="Draw" rules={[{ required: true }]}>
                  <TimeField />
                </Form.Item>
              </Col>
            </Row>
          </>
        )}
      </FormModal>

      <FormModal<{ date: Dayjs; subCategoryId?: number }>
        open={generating}
        title="Create a day’s Kubera draws"
        okText="Create draws"
        initialValues={{ date: dayjs().add(1, 'day') }}
        onClose={() => setGenerating(false)}
        onSubmit={(v) => generate.mutateAsync({ date: fromDate(v.date)!, subCategoryId: v.subCategoryId || undefined })}
      >
        {() => (
          <>
            <Form.Item name="date" label="Day" rules={[{ required: true }]}>
              <DatePicker style={{ width: '100%' }} format="DD-MM-YYYY" />
            </Form.Item>
            <Form.Item
              name="subCategoryId"
              label="Lottery"
              extra="Leave empty to create the day for every Kubera lottery."
            >
              <BrandSelect kind="kubera" allowClear />
            </Form.Item>
          </>
        )}
      </FormModal>
    </>
  );
}
