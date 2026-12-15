import { DeleteOutlined, EditOutlined, PlusOutlined, QrcodeOutlined, UploadOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Empty,
  Form,
  Image,
  Input,
  InputNumber,
  Progress,
  Select,
  Skeleton,
  Space,
  Switch,
  Tag,
  Typography,
  Upload,
  type UploadFile,
  Tooltip,
} from 'antd';
import { useState } from 'react';
import { api } from '../../api/client';
import { del, patch, useApi, useApiMutation } from '../../api/hooks';
import { FormModal, PageHeader } from '../../components/common';
import { useConfirm } from '../../components/useConfirm';
import { useAuth } from '../../auth/AuthProvider';
import { dateTime, money } from '../../lib/format';

/** Deposits waiting for approval on this account, and whether approving them all would pass the limit. */
function PendingLine({ a }: { a: UpiAccount }) {
  if (!a.pendingCount) return <div className="upi-pending muted">No deposits waiting for approval</div>;
  const over = Number(a.acceptedToday) + Number(a.pendingAmount) > Number(a.dailyLimit);
  return (
    <div className="upi-pending">
      <span className="upi-pending-dot" aria-hidden />
      Waiting for approval: <b className="tabular">{money(a.pendingAmount)}</b>{' '}
      <span className="muted">
        ({a.pendingCount} deposit{a.pendingCount === 1 ? '' : 's'}, not counted yet)
      </span>
      {over ? (
        <Tag color="warning" style={{ marginInlineStart: 6 }}>
          Would pass the limit
        </Tag>
      ) : null}
    </div>
  );
}

interface UpiAccount {
  id: number;
  name: string;
  upiId: string;
  timeSlot: string;
  qrCodeUrl: string | null;
  enabled: boolean;
  dailyLimit: string;
  acceptedToday: string;
  remainingToday: string;
  limitReached: boolean;
  /** deposits waiting for approval (owner 2026-12-08); not counted until approved */
  pendingCount: number;
  pendingAmount: string;
  /** what new deposits may still add (limit less approved and waiting) */
  availableForNew: string;
  /** whether customers are sent to this account, and why not */
  status: 'receiving' | 'disabled' | 'limit_reached' | 'limit_reserved';
  statusReason: string;
  disabledBy: string | null;
  disabledAt: string | null;
}

const STATUS_TAG: Record<UpiAccount['status'], { color: string; label: string }> = {
  receiving: { color: 'success', label: 'Receiving' },
  disabled: { color: 'default', label: 'Disabled' },
  limit_reached: { color: 'error', label: 'Daily limit reached' },
  limit_reserved: { color: 'warning', label: 'Full with waiting deposits' },
};

/** Status tag of an account, with the reason it is not given to customers. */
function StatusTag({ a }: { a: UpiAccount }) {
  const tag = STATUS_TAG[a.status] ?? STATUS_TAG.disabled;
  const who =
    a.status === 'disabled' && a.disabledAt
      ? ` Switched off${a.disabledBy ? ` by ${a.disabledBy}` : ''} on ${dateTime(a.disabledAt)}.`
      : '';
  return (
    <Tooltip title={`${a.statusReason}${who}`}>
      <Tag color={tag.color}>{tag.label}</Tag>
    </Tooltip>
  );
}

/** The time slots of the API (PHP values): a customer is shown the account of the current slot. */
const SLOTS = [
  '06:00 AM - 09:00 AM',
  '09:00 AM - 12:00 PM',
  '12:00 PM - 03:00 PM',
  '03:00 PM - 06:00 PM',
  '06:00 PM - 08:00 PM',
  '08:00 PM - 10:00 PM',
  '10:00 PM - 02:00 AM',
  '02:00 AM - 06:00 AM',
];

interface FormValues {
  name: string;
  upiId: string;
  timeSlot: string;
  dailyLimit: number;
  qrCode?: UploadFile[];
}

const DEFAULT_DAILY_LIMIT = 100000;

/** The QR image (click it to see it full size), or a clear placeholder when there is none or the file is missing. */
function QrImage({ url, upiId }: { url: string | null; upiId: string }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return (
      <div className="upi-qr upi-qr-missing" title={url ? 'The QR image file is missing on the server' : 'No QR image'}>
        <QrcodeOutlined />
        <span>{url ? 'Image missing' : 'No image'}</span>
      </div>
    );
  }
  return (
    <div className="upi-qr">
      <Image src={url} alt={`QR code of ${upiId}`} onError={() => setFailed(true)} preview />
    </div>
  );
}

/** UPI accounts customers pay deposits into (PHP "Add Upi Details"), one per time slot. */
export function UpiAccountsPage() {
  const { identity } = useAuth();
  const isSuperAdmin =
    identity?.role === 'super_admin' || identity?.roles.some((role) => role.key === 'super_admin') === true;
  const [editing, setEditing] = useState<UpiAccount | 'new' | null>(null);
  const accounts = useApi<UpiAccount[]>('/admin/payment-accounts');
  const confirm = useConfirm();
  const refresh = ['/admin/payment-accounts'];
  const save = useApiMutation(
    (v: { id?: number; values: FormValues }) => {
      const form = new FormData();
      form.set('name', v.values.name);
      form.set('upiId', v.values.upiId);
      form.set('timeSlot', v.values.timeSlot);
      form.set('dailyLimit', String(v.values.dailyLimit));
      const file = v.values.qrCode?.[0]?.originFileObj;
      if (file) form.set('qrCode', file);
      return v.id
        ? api(`/admin/payment-accounts/${v.id}`, { method: 'PATCH', form })
        : api('/admin/payment-accounts', { method: 'POST', form });
    },
    { refresh, done: 'UPI account saved', quiet: true },
  );
  const remove = useApiMutation((id: number) => del(`/admin/payment-accounts/${id}`), { refresh, quiet: true });
  const changeEnabled = useApiMutation(
    (v: { id: number; enabled: boolean }) => patch(`/admin/payment-accounts/${v.id}/enabled`, { enabled: v.enabled }),
    { refresh, done: 'Payment account status saved', quiet: true },
  );
  const rows = [...(accounts.data?.data ?? [])].sort((a, b) => SLOTS.indexOf(a.timeSlot) - SLOTS.indexOf(b.timeSlot));
  const covered = new Set(rows.map((r) => r.timeSlot));
  const missing = SLOTS.filter((s) => !covered.has(s));
  const receivingSlots = new Set(rows.filter((r) => r.status === 'receiving').map((r) => r.timeSlot));
  const blocked = SLOTS.filter((s) => covered.has(s) && !receivingSlots.has(s));
  const noneReceiving = rows.length > 0 && receivingSlots.size === 0;

  return (
    <>
      <PageHeader
        description="Customers see an enabled account for the current time slot. Each account takes deposits up to its daily limit (₹1,00,000 unless changed with Edit). When approved and waiting deposits fill an account, new customers are sent to another enabled account automatically, of the same slot first; the waiting deposits can still be approved."
        actions={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing('new')}>
            New UPI account
          </Button>
        }
      />
      {missing.length && rows.length ? (
        <Card className="panel-card" variant="borderless" style={{ marginBottom: 16 }}>
          <Typography.Text type="warning">Slots without an account: </Typography.Text>
          {missing.map((s) => (
            <Tag key={s}>{s}</Tag>
          ))}
        </Card>
      ) : null}
      {noneReceiving ? (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
          title="No account can take new deposits right now"
          description="Every account is switched off or full for today, so customers cannot add money. Enable an account or raise a daily limit."
        />
      ) : blocked.length ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          title="Some slots have no account taking deposits"
          description={
            <>
              Customers in these slots are sent to an account of another slot until one is enabled or a limit is raised:{' '}
              {blocked.map((s) => (
                <Tag key={s}>{s}</Tag>
              ))}
            </>
          }
        />
      ) : null}
      {accounts.isLoading ? (
        <Card className="panel-card" variant="borderless">
          <Skeleton active />
        </Card>
      ) : rows.length === 0 ? (
        <Card className="panel-card" variant="borderless">
          <Empty description="No UPI accounts yet — customers cannot add money" />
        </Card>
      ) : (
        <div className="dash-grid upi-grid">
          {rows.map((a) => (
            <div key={a.id} className="panel-card upi-card">
              <div className="upi-main">
                <QrImage url={a.qrCodeUrl} upiId={a.upiId} />
                <div className="upi-body">
                  <Tag color="geekblue">{a.timeSlot}</Tag>
                  <div className="upi-name">{a.name}</div>
                  <Typography.Text copyable className="mono-number upi-id">
                    {a.upiId}
                  </Typography.Text>
                </div>
              </div>
              <div className="upi-usage">
                <div className="upi-usage-line">
                  <span>
                    Today <b className="tabular">{money(a.acceptedToday)}</b> of{' '}
                    <span className="tabular">{money(a.dailyLimit)}</span>
                  </span>
                  <StatusTag a={a} />
                </div>
                <Progress
                  percent={Math.min(
                    100,
                    ((Number(a.acceptedToday) + Number(a.pendingAmount)) / Math.max(1, Number(a.dailyLimit))) * 100,
                  )}
                  success={{
                    percent: Math.min(100, (Number(a.acceptedToday) / Math.max(1, Number(a.dailyLimit))) * 100),
                    strokeColor: a.limitReached ? '#dc2626' : '#4f46e5',
                  }}
                  strokeColor="#f59e0b"
                  showInfo={false}
                  size="small"
                  aria-label="Share of the daily limit used today, and what waiting deposits would add"
                />
                <PendingLine a={a} />
                {a.status === 'receiving' ? (
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    New deposits may add <span className="tabular">{money(a.availableForNew)}</span> more today
                  </Typography.Text>
                ) : (
                  <Typography.Text type={a.status === 'disabled' ? 'secondary' : 'warning'} style={{ fontSize: 12 }}>
                    {a.statusReason}
                    {a.status === 'disabled' && a.disabledAt
                      ? ` Switched off${a.disabledBy ? ` by ${a.disabledBy}` : ''} on ${dateTime(a.disabledAt)}.`
                      : ''}
                  </Typography.Text>
                )}
              </div>
              <div className="upi-actions">
                {isSuperAdmin ? (
                  <Switch
                    checked={a.enabled}
                    checkedChildren="Enabled"
                    unCheckedChildren="Disabled"
                    onChange={(enabled) => changeEnabled.mutate({ id: a.id, enabled })}
                    aria-label={`${a.enabled ? 'Disable' : 'Enable'} ${a.upiId}`}
                  />
                ) : (
                  <span />
                )}
                <Space size={8}>
                  <Button icon={<EditOutlined />} onClick={() => setEditing(a)}>
                    Edit
                  </Button>
                  <Tooltip title={'Delete UPI account'}>
                    <Button
                      danger
                      icon={<DeleteOutlined />}
                      aria-label="Delete UPI account"
                      onClick={() =>
                        confirm({
                          title: `Delete ${a.upiId}?`,
                          content: `Customers adding money during ${a.timeSlot} see no account until another one is set for this slot.`,
                          okText: 'Delete',
                          danger: true,
                          done: 'UPI account deleted',
                          action: () => remove.mutateAsync(a.id),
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

      <FormModal<FormValues>
        open={editing !== null}
        title={editing === 'new' ? 'New UPI account' : 'Edit UPI account'}
        initialValues={
          editing && editing !== 'new'
            ? {
                name: editing.name,
                upiId: editing.upiId,
                timeSlot: editing.timeSlot,
                dailyLimit: Number(editing.dailyLimit),
              }
            : { dailyLimit: DEFAULT_DAILY_LIMIT }
        }
        onClose={() => setEditing(null)}
        onSubmit={(values) => save.mutateAsync({ id: editing && editing !== 'new' ? editing.id : undefined, values })}
      >
        {() => (
          <>
            <Form.Item name="name" label="Account name" rules={[{ required: true, whitespace: true, max: 100 }]}>
              <Input placeholder="Name shown to customers" />
            </Form.Item>
            <Form.Item
              name="upiId"
              label="UPI ID"
              rules={[{ required: true }, { pattern: /^[\w.-]{2,}@[a-zA-Z]{2,}$/, message: 'Like name@okaxis' }]}
            >
              <Input placeholder="name@bank" />
            </Form.Item>
            <Form.Item name="timeSlot" label="Time slot" rules={[{ required: true }]}>
              <Select options={SLOTS.map((s) => ({ value: s, label: s }))} />
            </Form.Item>
            <Form.Item
              name="dailyLimit"
              label="Daily limit (₹)"
              extra="Approved deposits this account may take per calendar day. Default ₹1,00,000."
              rules={[{ required: true, message: 'Enter the daily limit' }]}
            >
              <InputNumber min={1} max={99999999} step={10000} precision={2} prefix="₹" style={{ width: '100%' }} />
            </Form.Item>
            {editing && editing !== 'new' && editing.qrCodeUrl ? (
              <Form.Item label="Current QR code">
                <QrImage url={editing.qrCodeUrl} upiId={editing.upiId} />
              </Form.Item>
            ) : null}
            <Form.Item
              name="qrCode"
              label="QR code image"
              valuePropName="fileList"
              getValueFromEvent={(e: { fileList: UploadFile[] }) => e.fileList.slice(-1)}
              rules={editing === 'new' ? [{ required: true, message: 'Upload the QR code' }] : []}
              extra={editing === 'new' ? 'PNG, JPG or WebP, up to 5 MB.' : 'Leave empty to keep the current QR code.'}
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
