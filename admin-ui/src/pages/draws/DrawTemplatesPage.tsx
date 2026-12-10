import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { Button, Card, Col, DatePicker, Form, Row, Space, Tooltip } from 'antd';
import { Table } from '../../components/ExcelTable';
import type { Dayjs } from 'dayjs';
import { useState } from 'react';
import { del, patch, post, useApi, useApiMutation } from '../../api/hooks';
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
import { useConfirm } from '../../components/useConfirm';
import { date, time } from '../../lib/format';
import { clientPaging } from '../../components/paging';

interface Template {
  id: number;
  subCategoryId: number;
  subCategoryName?: string;
  startDate: string;
  startTime: string;
  endTime: string;
  drawTime: string;
}

interface TemplateForm {
  subCategoryId: number;
  startDate: Dayjs;
  startTime: Dayjs;
  endTime: Dayjs;
  drawTime: Dayjs;
}

/** The daily draw timetable (PHP "Set Date & Time"): the scheduler creates each day's draws from it. */
export function DrawTemplatesPage() {
  const [brand, setBrand] = useState(0);
  const [editing, setEditing] = useState<Template | 'new' | null>(null);
  const templates = useApi<Template[]>('/admin/draw-templates', brand ? { subCategoryId: brand } : undefined);
  const confirm = useConfirm();
  const refresh = ['/admin/draw-templates'];
  const save = useApiMutation(
    (v: { id?: number; body: Record<string, unknown> }) =>
      v.id ? patch(`/admin/draw-templates/${v.id}`, v.body) : post('/admin/draw-templates', v.body),
    { refresh, done: 'Draw time saved', quiet: true },
  );
  const remove = useApiMutation((id: number) => del(`/admin/draw-templates/${id}`), { refresh, quiet: true });

  return (
    <>
      <PageHeader
        description="Each row is a daily draw: sales open at the start time, close at the end time, and the result is due at the draw time. A cross-midnight schedule such as 12:00 PM–11:50 AM creates the next day's draw and gives a 24-hour sales window. Draws are created from this timetable every day."
        actions={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing('new')}>
            New draw time
          </Button>
        }
      />
      <Card className="panel-card" variant="borderless">
        <BrandSelect
          kind="digits"
          allowAll
          value={brand}
          onChange={setBrand}
          style={{ width: 260, marginBottom: 16 }}
        />
        <Table<Template>
          rowKey="id"
          loading={templates.isLoading}
          // newest "From" date first (owner 2026-12-07), then by draw time within a date
          dataSource={[...(templates.data?.data ?? [])].sort(
            (a, b) => b.startDate.localeCompare(a.startDate) || a.drawTime.localeCompare(b.drawTime),
          )}
          pagination={clientPaging}
          locale={{ emptyText: 'No draw times yet' }}
          columns={[
            {
              title: 'Lottery',
              dataIndex: 'subCategoryName',
              render: (n: string | undefined, r) => n ?? `#${r.subCategoryId}`,
            },
            { title: 'Sales open', className: 'nowrap', dataIndex: 'startTime', render: time },
            { title: 'Sales close', className: 'nowrap', dataIndex: 'endTime', render: time },
            { title: 'Draw', className: 'nowrap', dataIndex: 'drawTime', render: (t: string) => <b>{time(t)}</b> },
            { title: 'From', dataIndex: 'startDate', render: date, className: 'muted nowrap' },
            {
              title: '',
              className: 'nowrap',
              width: 110,
              align: 'right',
              render: (_, row) => (
                <Space>
                  <Tooltip title="Edit">
                    <Button
                      type="text"
                      icon={<EditOutlined />}
                      onClick={() => setEditing(row)}
                      aria-label="Edit draw time"
                    />
                  </Tooltip>
                  <Tooltip title="Delete">
                    <Button
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      aria-label="Delete draw time"
                      onClick={() =>
                        confirm({
                          title: `Delete the ${time(row.drawTime)} draw time?`,
                          content: 'Draws already created stay; no new ones are created from this row.',
                          okText: 'Delete',
                          danger: true,
                          done: 'Draw time deleted',
                          action: () => remove.mutateAsync(row.id),
                        })
                      }
                    />
                  </Tooltip>
                </Space>
              ),
            },
          ]}
        />
      </Card>
      <FormModal<TemplateForm>
        open={editing !== null}
        title={editing === 'new' ? 'New draw time' : 'Edit draw time'}
        initialValues={
          editing && editing !== 'new'
            ? {
                subCategoryId: editing.subCategoryId,
                startDate: toDate(editing.startDate)!,
                startTime: toTime(editing.startTime)!,
                endTime: toTime(editing.endTime)!,
                drawTime: toTime(editing.drawTime)!,
              }
            : brand
              ? { subCategoryId: brand }
              : undefined
        }
        onClose={() => setEditing(null)}
        onSubmit={(v) =>
          save.mutateAsync({
            id: editing && editing !== 'new' ? editing.id : undefined,
            body: {
              ...(editing === 'new' ? { subCategoryId: v.subCategoryId } : {}),
              startDate: fromDate(v.startDate),
              startTime: fromTime(v.startTime),
              endTime: fromTime(v.endTime),
              drawTime: fromTime(v.drawTime),
            },
          })
        }
      >
        {(form) => (
          <>
            {editing === 'new' ? (
              <Button
                style={{ marginBottom: 16 }}
                onClick={() =>
                  form.setFieldsValue({
                    startTime: toTime('12:00:00') ?? undefined,
                    endTime: toTime('11:50:00') ?? undefined,
                    drawTime: toTime('12:00:00') ?? undefined,
                  })
                }
              >
                Use 24-hour window (12:00 PM to 11:50 AM)
              </Button>
            ) : null}
            <Form.Item name="subCategoryId" label="Lottery" rules={[{ required: true, message: 'Choose a lottery' }]}>
              <BrandSelect kind="digits" disabled={editing !== 'new'} />
            </Form.Item>
            <Form.Item name="startDate" label="Use from" rules={[{ required: true }]}>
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
    </>
  );
}
