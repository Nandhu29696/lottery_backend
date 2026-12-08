import {
  CheckOutlined,
  DeleteOutlined,
  EditOutlined,
  PictureOutlined,
  PlusOutlined,
  SendOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import {
  Button,
  Card,
  DatePicker,
  Empty,
  Form,
  Input,
  InputNumber,
  Radio,
  Segmented,
  Skeleton,
  Space,
  Switch,
  Tag,
  Typography,
  Upload,
  type UploadFile,
  Tooltip,
} from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useState } from 'react';
import { api } from '../../api/client';
import { del, patch, post, useApi, useApiMutation } from '../../api/hooks';
import { FormModal, fromDate, PageHeader, toDate } from '../../components/common';
import { DataTable } from '../../components/DataTable';
import { useConfirm } from '../../components/useConfirm';
import { count, date, dateTime } from '../../lib/format';

// ------------------------------------------------------------------ banners

interface Banner {
  id: number;
  title: string;
  description: string;
  imageUrl: string | null;
  startDate: string;
  endDate: string;
  status: 'active' | 'inactive';
}

function BannerImage({ url, title }: { url: string | null; title: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="banner-image">
      {url && !failed ? (
        <img src={url} alt={title} onError={() => setFailed(true)} />
      ) : (
        <span>
          <PictureOutlined /> {url ? 'Image missing' : 'No image'}
        </span>
      )}
    </div>
  );
}

const showing = (b: Banner) => {
  const today = dayjs().format('YYYY-MM-DD');
  return b.status === 'active' && b.startDate <= today && b.endDate >= today;
};

export function BannersPage() {
  const banners = useApi<Banner[]>('/admin/banners');
  const [editing, setEditing] = useState<Banner | 'new' | null>(null);
  const confirm = useConfirm();
  const refresh = ['/admin/banners'];
  const save = useApiMutation(
    (v: {
      id?: number;
      values: { title: string; description?: string; dates: [Dayjs, Dayjs]; active: boolean; image?: UploadFile[] };
    }) => {
      const form = new FormData();
      form.set('title', v.values.title);
      form.set('description', v.values.description ?? '');
      form.set('startDate', fromDate(v.values.dates[0])!);
      form.set('endDate', fromDate(v.values.dates[1])!);
      form.set('status', v.values.active ? 'active' : 'inactive');
      const file = v.values.image?.[0]?.originFileObj;
      if (file) form.set('image', file);
      return v.id
        ? api(`/admin/banners/${v.id}`, { method: 'PATCH', form })
        : api('/admin/banners', { method: 'POST', form });
    },
    { refresh, done: 'Banner saved', quiet: true },
  );
  const remove = useApiMutation((id: number) => del(`/admin/banners/${id}`), { refresh, quiet: true });

  return (
    <>
      <PageHeader
        description="Banners slide on the app’s home screen between their start and end dates while active."
        actions={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing('new')}>
            New banner
          </Button>
        }
      />
      {banners.isLoading ? (
        <Card className="panel-card" variant="borderless">
          <Skeleton active />
        </Card>
      ) : (banners.data?.data ?? []).length === 0 ? (
        <Card className="panel-card" variant="borderless">
          <Empty description="No banners" />
        </Card>
      ) : (
        <div className="dash-grid upi-grid">
          {(banners.data?.data ?? []).map((b) => (
            <div key={b.id} className="panel-card banner-card">
              <BannerImage url={b.imageUrl} title={b.title} />
              <div style={{ padding: 16 }}>
                <Space style={{ marginBottom: 6 }}>
                  {showing(b) ? (
                    <Tag color="success">Showing now</Tag>
                  ) : (
                    <Tag>{b.status === 'active' ? 'Not in its dates' : 'Inactive'}</Tag>
                  )}
                </Space>
                <div className="upi-name">{b.title}</div>
                <Typography.Paragraph type="secondary" ellipsis={{ rows: 2 }} style={{ marginBottom: 8 }}>
                  {b.description || '—'}
                </Typography.Paragraph>
                <div className="muted" style={{ fontSize: 12, marginBottom: 12 }}>
                  {date(b.startDate)} → {date(b.endDate)}
                </div>
                <Space>
                  <Button icon={<EditOutlined />} onClick={() => setEditing(b)}>
                    Edit
                  </Button>
                  <Tooltip title={'Delete banner'}>
                    <Button
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      aria-label="Delete banner"
                      onClick={() =>
                        confirm({
                          title: `Delete “${b.title}”?`,
                          content: 'It disappears from the app at once.',
                          okText: 'Delete',
                          danger: true,
                          done: 'Banner deleted',
                          action: () => remove.mutateAsync(b.id),
                        })
                      }
                    />
                  </Tooltip>
                </Space>
              </div>
            </div>
          ))}
        </div>
      )}
      <FormModal<{ title: string; description?: string; dates: [Dayjs, Dayjs]; active: boolean; image?: UploadFile[] }>
        open={editing !== null}
        title={editing === 'new' ? 'New banner' : 'Edit banner'}
        initialValues={
          editing && editing !== 'new'
            ? {
                title: editing.title,
                description: editing.description,
                dates: [toDate(editing.startDate)!, toDate(editing.endDate)!],
                active: editing.status === 'active',
              }
            : { active: true, dates: [dayjs(), dayjs().add(30, 'day')] }
        }
        onClose={() => setEditing(null)}
        onSubmit={(values) => save.mutateAsync({ id: editing && editing !== 'new' ? editing.id : undefined, values })}
      >
        {() => (
          <>
            <Form.Item name="title" label="Title" rules={[{ required: true, max: 255 }]}>
              <Input />
            </Form.Item>
            <Form.Item name="description" label="Description" rules={[{ max: 1000 }]}>
              <Input.TextArea rows={2} />
            </Form.Item>
            <Form.Item name="dates" label="Show from – until" rules={[{ required: true }]}>
              <DatePicker.RangePicker format="DD-MM-YYYY" style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="active" label="Active" valuePropName="checked">
              <Switch />
            </Form.Item>
            <Form.Item
              name="image"
              label="Image"
              valuePropName="fileList"
              getValueFromEvent={(e: { fileList: UploadFile[] }) => e.fileList.slice(-1)}
              rules={editing === 'new' ? [{ required: true, message: 'Choose an image' }] : []}
              extra={
                editing === 'new' ? 'Wide image (about 3:1), up to 5 MB.' : 'Leave empty to keep the current image.'
              }
            >
              <Upload
                beforeUpload={() => false}
                accept="image/png,image/jpeg,image/webp,image/gif"
                listType="picture"
                maxCount={1}
              >
                <Button icon={<UploadOutlined />}>Choose image</Button>
              </Upload>
            </Form.Item>
          </>
        )}
      </FormModal>
    </>
  );
}

// ------------------------------------------------------------------ notifications

interface Notification {
  id: number;
  title: string;
  message: string;
  sentDate: string;
  recipients: number;
  read: number;
}

export function NotificationsPage() {
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState<Notification | null>(null);
  const confirm = useConfirm();
  const refresh = ['/admin/notifications'];
  const send = useApiMutation(
    (v: { title: string; message: string; to: 'all' | 'one'; userId?: number }) =>
      post('/admin/notifications', {
        title: v.title,
        message: v.message,
        userId: v.to === 'one' ? v.userId : undefined,
      }),
    {
      refresh,
      quiet: true,
      done: (r) => `Sent to ${count((r.data as { recipients: number }).recipients)} customer(s)`,
    },
  );
  const edit = useApiMutation(
    (v: { id: number; title: string; message: string }) => patch(`/admin/notifications/${v.id}`, v),
    {
      refresh,
      done: 'Notification updated',
      quiet: true,
    },
  );
  const remove = useApiMutation((id: number) => del(`/admin/notifications/${id}`), { refresh, quiet: true });

  return (
    <>
      <PageHeader
        description="Messages customers see in the app. Send to everyone or to one customer; editing or deleting a broadcast changes every copy."
        actions={
          <Button type="primary" icon={<SendOutlined />} onClick={() => setSending(true)}>
            Send notification
          </Button>
        }
      />
      <Card className="panel-card" variant="borderless">
        <DataTable<Notification>
          path="/admin/notifications"
          rowKey="id"
          emptyText="No notifications sent yet"
          columns={[
            { title: 'Sent', className: 'nowrap', dataIndex: 'sentDate', render: dateTime },
            { title: 'Title', dataIndex: 'title', render: (t: string) => <b>{t}</b> },
            {
              title: 'Message',
              dataIndex: 'message',
              render: (m: string) => (
                <Typography.Text ellipsis style={{ maxWidth: 360 }}>
                  {m}
                </Typography.Text>
              ),
            },
            {
              title: 'Sent to',
              dataIndex: 'recipients',
              align: 'right',
              render: (n: number) => (n === 1 ? '1 customer' : `${count(n)} customers`),
            },
            {
              title: 'Read',
              dataIndex: 'read',
              align: 'right',
              render: (n: number, r) => `${count(n)} / ${count(r.recipients)}`,
            },
            {
              title: '',
              className: 'nowrap',
              align: 'right',
              render: (_, n) => (
                <Space>
                  <Tooltip title={'Edit'}>
                    <Button type="text" icon={<EditOutlined />} aria-label="Edit" onClick={() => setEditing(n)} />
                  </Tooltip>
                  <Tooltip title={'Delete'}>
                    <Button
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      aria-label="Delete"
                      onClick={() =>
                        confirm({
                          title: `Delete “${n.title}”?`,
                          content: `It disappears for all ${count(n.recipients)} recipient(s).`,
                          okText: 'Delete',
                          danger: true,
                          done: 'Notification deleted',
                          action: () => remove.mutateAsync(n.id),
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
      <FormModal<{ title: string; message: string; to: 'all' | 'one'; userId?: number }>
        open={sending}
        title="Send notification"
        okText="Send"
        initialValues={{ to: 'all' }}
        onClose={() => setSending(false)}
        onSubmit={(v) => send.mutateAsync(v)}
      >
        {(form) => (
          <>
            <Form.Item name="to" label="To">
              <Radio.Group
                optionType="button"
                options={[
                  { value: 'all', label: 'Every customer' },
                  { value: 'one', label: 'One customer' },
                ]}
              />
            </Form.Item>
            <Form.Item noStyle shouldUpdate={(a, b) => a.to !== b.to}>
              {() =>
                form.getFieldValue('to') === 'one' ? (
                  <Form.Item name="userId" label="Customer id" rules={[{ required: true }]}>
                    <InputNumber min={1} style={{ width: '100%' }} />
                  </Form.Item>
                ) : null
              }
            </Form.Item>
            <Form.Item name="title" label="Title" rules={[{ required: true, max: 255 }]}>
              <Input />
            </Form.Item>
            <Form.Item name="message" label="Message" rules={[{ required: true, max: 2000 }]}>
              <Input.TextArea rows={4} showCount maxLength={2000} />
            </Form.Item>
          </>
        )}
      </FormModal>
      <FormModal<{ title: string; message: string }>
        open={editing !== null}
        title="Edit notification"
        initialValues={editing ? { title: editing.title, message: editing.message } : undefined}
        onClose={() => setEditing(null)}
        onSubmit={(v) => edit.mutateAsync({ id: editing!.id, ...v })}
      >
        {() => (
          <>
            <Form.Item name="title" label="Title" rules={[{ required: true, max: 255 }]}>
              <Input />
            </Form.Item>
            <Form.Item name="message" label="Message" rules={[{ required: true, max: 2000 }]}>
              <Input.TextArea rows={4} />
            </Form.Item>
          </>
        )}
      </FormModal>
    </>
  );
}

// ------------------------------------------------------------------ support

interface SupportRequest {
  id: number;
  userId: number;
  customerName: string | null;
  customerMobile: string | null;
  /** who sent it: a customer (app), a shop (shop app) or an agent */
  sender?: {
    type: 'customer' | 'shop' | 'agent';
    id: number;
    name: string | null;
    mobile: string | null;
    /** shop: its unique code; agent: referral code */
    code?: string | null;
    /** customer: the customer's agent */
    agentName?: string | null;
    agentCode?: string | null;
    /** shop: where it is */
    region?: string | null;
    area?: string | null;
  };
  message: string;
  createdAt: string;
  read: boolean;
}

const SENDER_LABEL = { customer: 'Customer', shop: 'Shop', agent: 'Agent' } as const;
const SENDER_COLOR = { customer: 'blue', shop: 'purple', agent: 'gold' } as const;

/** Owner 2026-12-08: who sent a support request, clearly — customer (and their agent), shop or agent. */
function SentBy({ s }: { s: SupportRequest }) {
  const from = s.sender ?? {
    type: 'customer' as const,
    id: s.userId,
    name: s.customerName,
    mobile: s.customerMobile,
  };
  const details =
    from.type === 'customer'
      ? from.agentName
        ? `Agent: ${from.agentName}${from.agentCode ? ` (${from.agentCode})` : ''}`
        : 'No agent (admin customer)'
      : from.type === 'shop'
        ? [from.code ? `Code ${from.code}` : null, from.region, from.area].filter(Boolean).join(' · ')
        : from.code
          ? `Agent code ${from.code}`
          : '';
  return (
    <div style={{ minWidth: 200 }}>
      <Tag color={SENDER_COLOR[from.type]}>{SENDER_LABEL[from.type]}</Tag>
      <b>{(from.type === 'shop' ? from.name?.replace(/ ([^)]*)$/, '') : from.name) ?? '—'}</b>{' '}
      <span className="muted">#{from.id}</span>
      <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
        <span className="tabular">{from.mobile ?? 'No mobile'}</span>
        {details ? <> · {details}</> : null}
      </div>
    </div>
  );
}

export function SupportPage() {
  const [filter, setFilter] = useState<'unread' | 'all'>('unread');
  const [sender, setSender] = useState<'all' | 'customer' | 'shop' | 'agent'>('all');
  const mark = useApiMutation((ids?: number[]) => post('/admin/support-requests/mark-read', ids ? { ids } : {}), {
    refresh: ['/admin/support-requests', '/admin/dashboard'],
    done: 'Marked as read',
  });
  return (
    <>
      <PageHeader
        description="Messages from customers (app), shops (shop app) and agents. Reply by phone or with a notification, then mark them read."
        actions={
          <Button icon={<CheckOutlined />} onClick={() => mark.mutate(undefined)} loading={mark.isPending}>
            Mark all read
          </Button>
        }
      />
      <Card className="panel-card" variant="borderless">
        <Segmented
          value={filter}
          onChange={(v) => setFilter(v as 'unread' | 'all')}
          options={[
            { label: 'Unread', value: 'unread' },
            { label: 'All', value: 'all' },
          ]}
          style={{ marginBottom: 16, marginRight: 12 }}
        />
        <Segmented
          value={sender}
          onChange={(v) => setSender(v as typeof sender)}
          options={[
            { label: 'Everyone', value: 'all' },
            { label: 'Customers', value: 'customer' },
            { label: 'Shops', value: 'shop' },
            { label: 'Agents', value: 'agent' },
          ]}
          style={{ marginBottom: 16 }}
        />
        <DataTable<SupportRequest>
          path="/admin/support-requests"
          rowKey="id"
          query={{ unread: filter === 'unread' ? 'true' : undefined, sender: sender === 'all' ? undefined : sender }}
          emptyText={filter === 'unread' ? 'No unread messages.' : 'No messages yet'}
          columns={[
            { title: 'Received', className: 'nowrap', dataIndex: 'createdAt', render: dateTime },
            { title: 'Sent by', render: (_, s) => <SentBy s={s} /> },
            {
              title: 'Message',
              dataIndex: 'message',
              render: (m: string) => <span style={{ whiteSpace: 'pre-wrap' }}>{m}</span>,
            },
            {
              title: '',
              className: 'nowrap',
              align: 'right',
              render: (_, s) =>
                s.read ? (
                  <Tag>Read</Tag>
                ) : (
                  <Button size="small" icon={<CheckOutlined />} onClick={() => mark.mutate([s.id])}>
                    Mark read
                  </Button>
                ),
            },
          ]}
        />
      </Card>
    </>
  );
}
