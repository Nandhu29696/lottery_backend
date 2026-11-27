import { DeleteOutlined, EditOutlined, PlusOutlined, QrcodeOutlined, UploadOutlined } from '@ant-design/icons';
import {
  Button,
  Card,
  Empty,
  Form,
  Input,
  Select,
  Skeleton,
  Space,
  Switch,
  Tag,
  Typography,
  Upload,
  type UploadFile,
} from 'antd';
import { useState } from 'react';
import { api } from '../../api/client';
import { del, patch, useApi, useApiMutation } from '../../api/hooks';
import { FormModal, PageHeader } from '../../components/common';
import { useConfirm } from '../../components/useConfirm';
import { useAuth } from '../../auth/AuthProvider';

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
  qrCode?: UploadFile[];
}

/** The QR image, or a clear placeholder when there is none or the file is missing. */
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
      <img src={url} alt={`QR code of ${upiId}`} onError={() => setFailed(true)} />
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

  return (
    <>
      <PageHeader
        description="Customers see an enabled account for the current time slot. Each account accepts up to ₹1,00,000 in approved deposits per calendar day; enable another account when the limit is reached."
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
              <QrImage url={a.qrCodeUrl} upiId={a.upiId} />
              <div className="upi-body">
                <Tag color="geekblue">{a.timeSlot}</Tag>
                <div className="upi-name">{a.name}</div>
                <Typography.Text copyable className="mono-number" style={{ fontWeight: 500 }}>
                  {a.upiId}
                </Typography.Text>
                <div style={{ marginTop: 8 }}>
                  <Typography.Text>
                    Today: {a.acceptedToday} / {a.dailyLimit}
                  </Typography.Text>
                  {a.limitReached ? (
                    <Tag color="error" style={{ marginLeft: 8 }}>
                      Daily limit reached
                    </Tag>
                  ) : (
                    <Tag color={a.enabled ? 'success' : 'default'} style={{ marginLeft: 8 }}>
                      {a.enabled ? 'Enabled' : 'Disabled'}
                    </Tag>
                  )}
                </div>
                <Space style={{ marginTop: 12 }}>
                  {isSuperAdmin ? (
                    <Switch
                      checked={a.enabled}
                      checkedChildren="Enabled"
                      unCheckedChildren="Disabled"
                      onChange={(enabled) => changeEnabled.mutate({ id: a.id, enabled })}
                      aria-label={`${a.enabled ? 'Disable' : 'Enable'} ${a.upiId}`}
                    />
                  ) : null}
                  <Button icon={<EditOutlined />} onClick={() => setEditing(a)}>
                    Edit
                  </Button>
                  <Button
                    danger
                    type="text"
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
            ? { name: editing.name, upiId: editing.upiId, timeSlot: editing.timeSlot }
            : undefined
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
