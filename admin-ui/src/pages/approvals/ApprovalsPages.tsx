import {
  CheckCircleFilled,
  ClockCircleOutlined,
  CloseCircleOutlined,
  DeleteOutlined,
  DownloadOutlined,
  MinusCircleOutlined,
  PlusOutlined,
  RedoOutlined,
  SendOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App,
  Button,
  Card,
  Checkbox,
  Col,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Radio,
  Row,
  Segmented,
  Select,
  Space,
  Table,
  Tag,
} from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useState, type ReactNode } from 'react';
import { download } from '../../api/client';
import { del, post, put, useApi, useApiMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { FormModal, fromDate, PageHeader } from '../../components/common';
import { ErrorAlert } from '../../components/ErrorAlert';
import { useConfirm } from '../../components/useConfirm';
import { messageOf } from '../../lib/errors';
import { count, date, dateTime, money, time } from '../../lib/format';

/*
 * APPROVALS_RESULTS_NOTIFICATIONS_PLAN.md: account approvals (§2), the payback setting
 * (§5), Kubera buying and selling (§6) and result notifications (§7).
 */

const STATE: Record<string, { label: string; color: string; icon: ReactNode }> = {
  pending: { label: 'Waiting for approval', color: 'gold', icon: <ClockCircleOutlined /> },
  approved: { label: 'Approved', color: 'success', icon: <CheckCircleFilled /> },
  rejected: { label: 'Rejected', color: 'error', icon: <CloseCircleOutlined /> },
};

// ---------------------------------------------------------------------------
// Account approvals
// ---------------------------------------------------------------------------

interface ApprovalRow {
  kind: 'customer' | 'shop';
  id: number;
  name: string | null;
  mobile: string | null;
  status: 'pending' | 'approved' | 'rejected';
  reason: string | null;
  requestedAt: string;
  decidedAt: string | null;
  decidedBy: { type: string; id: string; name: string | null } | null;
}

export function AccountApprovalsPage() {
  const { identity } = useAuth();
  const canDecide = can(identity, ['customers.edit']);
  const confirm = useConfirm();
  const [kind, setKind] = useState<'customer' | 'shop' | undefined>('customer');
  const [status, setStatus] = useState<string | undefined>('pending');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [rejecting, setRejecting] = useState<ApprovalRow | null>(null);
  const list = useApi<ApprovalRow[]>(
    '/admin/account-approvals',
    { kind, status, page, limit },
    { placeholderData: (p) => p },
  );
  const reject = useApiMutation((v: { reason: string }) => post(`/admin/customers/${rejecting!.id}/reject`, v), {
    refresh: ['/admin/account-approvals'],
    done: 'Account rejected',
    quiet: true,
  });

  return (
    <>
      <PageHeader description="New customers wait here until someone approves them; until then they cannot sign in, buy, deposit or withdraw. Customers who had an account before approvals started are not affected. Shops are activated on the Shops screen and are listed here with who activated them." />
      <Card className="panel-card" variant="borderless">
        <Space wrap style={{ marginBottom: 16 }}>
          <Segmented
            value={kind ?? 'all'}
            onChange={(v) => {
              setKind(v === 'all' ? undefined : (v as 'customer' | 'shop'));
              setPage(1);
            }}
            options={[
              { value: 'customer', label: 'Customers' },
              { value: 'shop', label: 'Shops' },
              { value: 'all', label: 'All' },
            ]}
          />
          <Segmented
            value={status ?? 'all'}
            onChange={(v) => {
              setStatus(v === 'all' ? undefined : String(v));
              setPage(1);
            }}
            options={[
              { value: 'pending', label: 'Waiting' },
              { value: 'approved', label: 'Approved' },
              { value: 'rejected', label: 'Rejected' },
              { value: 'all', label: 'All' },
            ]}
          />
        </Space>
        {list.error ? <ErrorAlert error={list.error} /> : null}
        <Table<ApprovalRow>
          rowKey={(r) => `${r.kind}-${r.id}`}
          size="middle"
          loading={list.isFetching}
          dataSource={list.data?.data ?? []}
          scroll={{ x: 900 }}
          locale={{ emptyText: status === 'pending' ? 'Nobody is waiting for approval' : 'No accounts' }}
          pagination={{
            current: page,
            pageSize: limit,
            total: (list.data?.meta?.total as number | undefined) ?? 0,
            showSizeChanger: true,
            onChange: (p, s) => {
              setPage(p);
              setLimit(s);
            },
          }}
          columns={[
            {
              title: 'Account',
              render: (_, r) => (
                <span>
                  <b>{r.name ?? '—'}</b> <Tag>{r.kind === 'customer' ? 'Customer' : 'Shop'}</Tag>
                  <div className="muted text-xs">{r.mobile ?? ''}</div>
                </span>
              ),
            },
            {
              title: 'State',
              render: (_, r) => (
                <Tag color={STATE[r.status]!.color} icon={STATE[r.status]!.icon}>
                  {STATE[r.status]!.label}
                </Tag>
              ),
            },
            { title: 'Signed up', dataIndex: 'requestedAt', render: (v: string) => dateTime(v) },
            {
              title: 'Decided by',
              render: (_, r) =>
                r.decidedBy ? (
                  <span>
                    {r.decidedBy.name ?? `${r.decidedBy.type} ${r.decidedBy.id}`}
                    <div className="muted text-xs">{r.decidedAt ? dateTime(r.decidedAt) : ''}</div>
                  </span>
                ) : (
                  <span className="muted">—</span>
                ),
            },
            {
              title: 'Reason',
              dataIndex: 'reason',
              render: (v: string | null) => v ?? <span className="muted">—</span>,
            },
            ...(canDecide
              ? [
                  {
                    title: '',
                    align: 'right' as const,
                    render: (_: unknown, r: ApprovalRow) =>
                      r.kind !== 'customer' ? (
                        <span className="muted text-xs">Activate on the Shops screen</span>
                      ) : (
                        <Space>
                          {r.status !== 'approved' ? (
                            <Button
                              size="small"
                              type="primary"
                              onClick={() =>
                                confirm({
                                  title: `Approve ${r.name ?? 'this customer'}?`,
                                  content: 'The customer can then sign in, buy tickets, deposit and withdraw.',
                                  okText: 'Approve',
                                  action: () =>
                                    post(`/admin/customers/${r.id}/approve`, {}).then(() => void list.refetch()),
                                  done: 'Account approved',
                                })
                              }
                            >
                              Approve
                            </Button>
                          ) : null}
                          {r.status !== 'rejected' ? (
                            <Button size="small" danger onClick={() => setRejecting(r)}>
                              Reject
                            </Button>
                          ) : null}
                        </Space>
                      ),
                  },
                ]
              : []),
          ]}
        />
      </Card>
      <FormModal<{ reason: string }>
        open={rejecting !== null}
        title={rejecting ? `Reject ${rejecting.name ?? 'customer'}` : ''}
        okText="Reject"
        onClose={() => setRejecting(null)}
        onSubmit={(v) => reject.mutateAsync(v)}
      >
        {() => (
          <>
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 12 }}
              title="The customer is signed out everywhere and cannot sign in until approved."
            />
            <Form.Item name="reason" label="Reason" rules={[{ required: true, min: 3, max: 200 }]}>
              <Input.TextArea rows={2} maxLength={200} />
            </Form.Item>
          </>
        )}
      </FormModal>
    </>
  );
}

// ---------------------------------------------------------------------------
// Payback setting (70/30 or 60/40)
// ---------------------------------------------------------------------------

interface PaybackSetting {
  setting: {
    targetPercent: number;
    split: string;
    options: { targetPercent: number; split: string }[];
    source: 'panel' | 'env';
    updatedAt: string | null;
  };
}

export function PaybackSettingCard() {
  const { identity } = useAuth();
  const canEdit = can(identity, ['catalogue.manage']);
  const view = useApi<PaybackSetting>('/admin/payback/target');
  const save = useApiMutation((targetPercent: number | null) => put('/admin/payback/target', { targetPercent }), {
    refresh: ['/admin/payback'],
    done: 'Payback setting saved',
  });
  const setting = view.data?.data.setting;
  if (!setting) return null;
  return (
    <Card className="panel-card" variant="borderless" title="Payback setting" style={{ marginBottom: 16 }}>
      <Space wrap align="center">
        <Radio.Group
          value={setting.targetPercent}
          disabled={!canEdit || save.isPending}
          optionType="button"
          buttonStyle="solid"
          onChange={(e) => save.mutate(Number(e.target.value))}
          options={setting.options.map((o) => ({
            value: o.targetPercent,
            label: `${o.split} — ${o.targetPercent}% paid back, ${100 - o.targetPercent}% margin`,
          }))}
        />
        {setting.source === 'panel' && canEdit ? (
          <Button size="small" onClick={() => save.mutate(null)}>
            Use the server default
          </Button>
        ) : null}
      </Space>
      <div className="muted text-xs" style={{ marginTop: 8 }}>
        The share of sales the prize tables are designed to pay back. It sets the target of the prize review and the
        limit for agents&apos; prices; it never changes or chooses a result.
        {setting.source === 'env'
          ? ' Now: the server default.'
          : setting.updatedAt
            ? ` Changed ${dateTime(setting.updatedAt)}.`
            : ''}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Kubera buying and selling
// ---------------------------------------------------------------------------

interface ActivityRow {
  side: 'bought' | 'sold';
  id: number;
  who: string | null;
  drawId: number;
  drawDate: string;
  drawTime: string;
  lottery: string | null;
  position: string;
  number: string;
  count: number;
  amount: string;
  winnings: string;
  at: string;
}
interface SideTotals {
  lines: number;
  tickets: number;
  amount: string;
  winnings: string;
}
interface Activity {
  totals: { bought: SideTotals | null; sold: SideTotals | null };
  rows: ActivityRow[];
}

const PRESETS = [
  { label: 'Today', value: [dayjs(), dayjs()] as [Dayjs, Dayjs] },
  { label: 'Last 7 days', value: [dayjs().subtract(6, 'day'), dayjs()] as [Dayjs, Dayjs] },
  { label: 'Last 30 days', value: [dayjs().subtract(29, 'day'), dayjs()] as [Dayjs, Dayjs] },
];

export function KuberaActivityPage() {
  const { message } = App.useApp();
  const [side, setSide] = useState<'all' | 'bought' | 'sold'>('all');
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().subtract(6, 'day'), dayjs()]);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const filter = { from: fromDate(range[0]), to: fromDate(range[1]), side };
  const report = useApi<Activity>(
    '/admin/reports/kubera-activity',
    { ...filter, page, limit },
    { placeholderData: (p) => p },
  );
  const t = report.data?.data.totals;
  const figure = (label: string, s: SideTotals | null | undefined) =>
    s ? (
      <div key={label}>
        <span>{label}</span>
        <b>
          {money(s.amount)} <span className="muted text-sm font-medium">· {count(s.tickets)} tickets</span>
        </b>
      </div>
    ) : null;

  return (
    <>
      <PageHeader description="Kubera tickets bought by customers in the app and sold by shops at the counter, together, for the dates you choose." />
      <Card className="panel-card" variant="borderless">
        <Space wrap style={{ marginBottom: 16 }}>
          <Segmented
            value={side}
            onChange={(v) => {
              setSide(v as typeof side);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'Bought and sold' },
              { value: 'bought', label: 'Bought in the app' },
              { value: 'sold', label: 'Sold at shops' },
            ]}
          />
          <DatePicker.RangePicker
            value={range}
            format="DD-MM-YYYY"
            allowClear={false}
            presets={PRESETS}
            onChange={(v) => {
              if (v && v[0] && v[1]) setRange([v[0], v[1]]);
              setPage(1);
            }}
          />
          <Button
            icon={<DownloadOutlined />}
            onClick={() =>
              download(
                '/admin/reports/kubera-activity',
                { ...filter, format: 'csv' } as never,
                'kubera-buying-selling.csv',
              ).catch((e: unknown) => message.error(messageOf(e)))
            }
          >
            Download CSV
          </Button>
        </Space>
        {report.error ? <ErrorAlert error={report.error} /> : null}
        <div className="result-stats" style={{ marginBottom: 16 }}>
          {figure('Bought in the app', t?.bought)}
          {figure('Sold at shops', t?.sold)}
          {t?.bought && t?.sold ? (
            <div>
              <span>Together</span>
              <b>{money(String(Number(t.bought.amount) + Number(t.sold.amount)))}</b>
            </div>
          ) : null}
        </div>
        <Table<ActivityRow>
          rowKey={(r) => `${r.side}-${r.id}`}
          size="middle"
          loading={report.isFetching}
          dataSource={report.data?.data.rows ?? []}
          scroll={{ x: 900 }}
          locale={{ emptyText: 'No Kubera tickets in this period' }}
          pagination={{
            current: page,
            pageSize: limit,
            total: (report.data?.meta?.total as number | undefined) ?? 0,
            showSizeChanger: true,
            onChange: (p, s) => {
              setPage(p);
              setLimit(s);
            },
          }}
          columns={[
            {
              title: 'Side',
              dataIndex: 'side',
              render: (s: ActivityRow['side']) =>
                s === 'bought' ? <Tag color="blue">Bought in the app</Tag> : <Tag color="purple">Sold at shop</Tag>,
            },
            { title: 'Customer / shop', dataIndex: 'who', render: (v: string | null) => v ?? '—' },
            {
              title: 'Draw',
              render: (_, r) => (
                <span>
                  {r.lottery ?? 'Kubera'}
                  <div className="muted text-xs">
                    {date(r.drawDate)} · {time(r.drawTime)}
                  </div>
                </span>
              ),
            },
            {
              title: 'Ticket',
              render: (_, r) => (
                <span>
                  <span className="mono-number">{r.number}</span> <Tag>{r.position}</Tag>
                </span>
              ),
            },
            { title: 'Count', dataIndex: 'count', align: 'right', render: count },
            { title: 'Amount', dataIndex: 'amount', align: 'right', render: money },
            { title: 'Winnings', dataIndex: 'winnings', align: 'right', render: money },
            { title: 'At', dataIndex: 'at', render: (v: string) => dateTime(v) },
          ]}
        />
      </Card>
    </>
  );
}

// ---------------------------------------------------------------------------
// Result notifications
// ---------------------------------------------------------------------------

type Kind = 'owner' | 'agent' | 'shop' | 'customer';
interface NotifyStatus {
  enabled: boolean;
  email: { configured: boolean; from: string | null; host: string | null };
  whatsapp: { configured: boolean; provider: string; template: string | null };
  groups: Kind[];
}
interface Recipient {
  id: number;
  channel: 'email' | 'whatsapp';
  address: string;
  name: string | null;
}
interface SendRow {
  id: number;
  drawKind: 'digits' | 'kubera';
  drawId: number;
  channel: 'email' | 'whatsapp';
  recipientKind: Kind;
  address: string;
  status: 'queued' | 'sent' | 'failed' | 'skipped';
  error: string | null;
  attempts: number;
  createdAt: string;
  sentAt: string | null;
}

const SEND_STATE: Record<SendRow['status'], { label: string; color: string; icon: ReactNode }> = {
  sent: { label: 'Sent', color: 'success', icon: <CheckCircleFilled /> },
  failed: { label: 'Failed', color: 'error', icon: <CloseCircleOutlined /> },
  skipped: { label: 'Not sent', color: 'default', icon: <MinusCircleOutlined /> },
  queued: { label: 'Sending', color: 'processing', icon: <ClockCircleOutlined /> },
};
const GROUP_LABEL: Record<Kind, string> = {
  owner: 'Owner list',
  agent: 'Agents',
  shop: 'Shops (WhatsApp)',
  customer: 'Customers who opted in (WhatsApp)',
};

function ChannelTag({ ok, label }: { ok: boolean; label: string }) {
  return (
    <Tag color={ok ? 'success' : 'default'} icon={ok ? <CheckCircleFilled /> : <MinusCircleOutlined />}>
      {label}: {ok ? 'configured' : 'not configured'}
    </Tag>
  );
}

export function ResultNotificationsPage() {
  const { identity } = useAuth();
  const canManage = can(identity, ['engagement.manage']);
  const canSend = can(identity, ['results.declare', 'engagement.manage']);
  const confirm = useConfirm();
  const [status, setStatus] = useState<SendRow['status'] | undefined>();
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [sending, setSending] = useState(false);
  const info = useApi<NotifyStatus>('/admin/notifications/status');
  const recipients = useApi<Recipient[]>('/admin/notifications/recipients');
  const sends = useApi<SendRow[]>(
    '/admin/notifications/sends',
    { status, page, limit: 20 },
    { placeholderData: (p) => p },
  );
  const groups = useApiMutation((g: Kind[]) => put('/admin/notifications/groups', { groups: g }), {
    refresh: ['/admin/notifications/status'],
    done: 'Saved',
  });
  const add = useApiMutation(
    (v: { channel: 'email' | 'whatsapp'; address: string; name?: string }) =>
      post('/admin/notifications/recipients', v),
    {
      refresh: ['/admin/notifications/recipients'],
      done: 'Added',
      quiet: true,
    },
  );
  const send = useApiMutation(
    (v: { drawKind: 'digits' | 'kubera'; drawId: number }) => post('/admin/notifications/send', v),
    {
      refresh: ['/admin/notifications/sends'],
      done: (r) => {
        const d = r.data as { queued: number; sent: number; failed: number };
        return `${d.sent} sent, ${d.failed} failed`;
      },
      quiet: true,
    },
  );
  const s = info.data?.data;
  const counts = (sends.data?.meta?.counts ?? {}) as Record<string, number>;

  return (
    <>
      <PageHeader
        description="Published results are sent by e-mail and WhatsApp. Each message shows whether it was sent or why it failed. Passwords and tokens stay in the server settings and are never shown."
        actions={
          canSend ? (
            <Button type="primary" icon={<SendOutlined />} onClick={() => setSending(true)}>
              Send a result
            </Button>
          ) : null
        }
      />
      {info.error ? <ErrorAlert error={info.error} /> : null}
      {s ? (
        <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
          <Col xs={24} lg={12}>
            <Card className="panel-card" variant="borderless" title="Channels">
              <Space wrap>
                <Tag color={s.enabled ? 'success' : 'gold'}>
                  {s.enabled ? 'Sent automatically after each result' : 'Automatic sending is off — send by hand'}
                </Tag>
                <ChannelTag ok={s.email.configured} label="E-mail" />
                <ChannelTag ok={s.whatsapp.configured} label="WhatsApp" />
              </Space>
              <div className="muted text-xs" style={{ marginTop: 8 }}>
                {s.email.configured ? `E-mail from ${s.email.from}. ` : 'E-mail needs SMTP_HOST and MAIL_FROM. '}
                {s.whatsapp.configured
                  ? `WhatsApp template "${s.whatsapp.template}".`
                  : 'WhatsApp needs WHATSAPP_PROVIDER=meta, WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID and an approved WHATSAPP_TEMPLATE.'}
              </div>
              <div className="subsection-title" style={{ marginTop: 16 }}>
                Who receives results
              </div>
              <Checkbox.Group
                value={s.groups}
                disabled={!canManage || groups.isPending}
                onChange={(v) => groups.mutate(v as Kind[])}
                options={(Object.keys(GROUP_LABEL) as Kind[]).map((k) => ({ value: k, label: GROUP_LABEL[k] }))}
              />
            </Card>
          </Col>
          <Col xs={24} lg={12}>
            <Card
              className="panel-card"
              variant="borderless"
              title="Owner list"
              extra={
                canManage ? (
                  <Button icon={<PlusOutlined />} onClick={() => setAdding(true)}>
                    Add
                  </Button>
                ) : null
              }
            >
              <Table<Recipient>
                rowKey="id"
                size="small"
                pagination={false}
                dataSource={recipients.data?.data ?? []}
                locale={{ emptyText: 'Nobody on the owner list yet' }}
                columns={[
                  {
                    title: 'Channel',
                    dataIndex: 'channel',
                    render: (c: string) => (c === 'email' ? 'E-mail' : 'WhatsApp'),
                  },
                  { title: 'Address', dataIndex: 'address' },
                  { title: 'Name', dataIndex: 'name', render: (v: string | null) => v ?? '—' },
                  ...(canManage
                    ? [
                        {
                          title: '',
                          align: 'right' as const,
                          render: (_: unknown, r: Recipient) => (
                            <Button
                              size="small"
                              danger
                              icon={<DeleteOutlined />}
                              aria-label="Remove"
                              onClick={() =>
                                confirm({
                                  title: `Remove ${r.address}?`,
                                  content: 'It no longer receives results.',
                                  okText: 'Remove',
                                  danger: true,
                                  action: () =>
                                    del(`/admin/notifications/recipients/${r.id}`).then(
                                      () => void recipients.refetch(),
                                    ),
                                  done: 'Removed',
                                })
                              }
                            />
                          ),
                        },
                      ]
                    : []),
                ]}
              />
            </Card>
          </Col>
        </Row>
      ) : null}
      <Card className="panel-card" variant="borderless" title="Messages sent">
        <Space wrap style={{ marginBottom: 12 }}>
          <Segmented
            value={status ?? 'all'}
            onChange={(v) => {
              setStatus(v === 'all' ? undefined : (v as SendRow['status']));
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'All' },
              { value: 'sent', label: `Sent${counts.sent ? ` (${counts.sent})` : ''}` },
              { value: 'failed', label: `Failed${counts.failed ? ` (${counts.failed})` : ''}` },
              { value: 'skipped', label: `Not sent${counts.skipped ? ` (${counts.skipped})` : ''}` },
            ]}
          />
        </Space>
        <Table<SendRow>
          rowKey="id"
          size="middle"
          loading={sends.isFetching}
          dataSource={sends.data?.data ?? []}
          scroll={{ x: 900 }}
          locale={{ emptyText: 'No messages yet' }}
          pagination={{
            current: page,
            pageSize: 20,
            total: (sends.data?.meta?.total as number | undefined) ?? 0,
            onChange: (p) => setPage(p),
          }}
          columns={[
            {
              title: 'Result',
              render: (_, r) => `${r.drawKind === 'digits' ? 'Digit draw' : 'Kubera draw'} #${r.drawId}`,
            },
            {
              title: 'To',
              render: (_, r) => (
                <span>
                  {r.address}
                  <div className="muted text-xs">
                    {r.channel === 'email' ? 'E-mail' : 'WhatsApp'} · {GROUP_LABEL[r.recipientKind]}
                  </div>
                </span>
              ),
            },
            {
              title: 'Status',
              render: (_, r) => (
                <span>
                  <Tag color={SEND_STATE[r.status].color} icon={SEND_STATE[r.status].icon}>
                    {SEND_STATE[r.status].label}
                  </Tag>
                  {r.error ? <div className="muted text-xs">{r.error}</div> : null}
                </span>
              ),
            },
            { title: 'Attempts', dataIndex: 'attempts', align: 'right' },
            { title: 'When', render: (_, r) => dateTime(r.sentAt ?? r.createdAt) },
            ...(canSend
              ? [
                  {
                    title: '',
                    align: 'right' as const,
                    render: (_: unknown, r: SendRow) =>
                      r.status === 'failed' || r.status === 'skipped' ? (
                        <Button
                          size="small"
                          icon={<RedoOutlined />}
                          onClick={() =>
                            confirm({
                              title: 'Send this message again?',
                              content: r.address,
                              okText: 'Send again',
                              action: () =>
                                post(`/admin/notifications/sends/${r.id}/retry`, {}).then(() => void sends.refetch()),
                              done: 'Sent again',
                            })
                          }
                        >
                          Send again
                        </Button>
                      ) : null,
                  },
                ]
              : []),
          ]}
        />
      </Card>
      <FormModal<{ channel: 'email' | 'whatsapp'; address: string; name?: string }>
        open={adding}
        title="Add to the owner list"
        okText="Add"
        initialValues={{ channel: 'email' }}
        onClose={() => setAdding(false)}
        onSubmit={(v) => add.mutateAsync(v)}
      >
        {() => (
          <>
            <Form.Item name="channel" label="Channel">
              <Radio.Group
                options={[
                  { value: 'email', label: 'E-mail' },
                  { value: 'whatsapp', label: 'WhatsApp' },
                ]}
              />
            </Form.Item>
            <Form.Item name="address" label="E-mail address or mobile with country code" rules={[{ required: true }]}>
              <Input placeholder="owner@example.com or 919876543210" />
            </Form.Item>
            <Form.Item name="name" label="Name">
              <Input maxLength={100} />
            </Form.Item>
          </>
        )}
      </FormModal>
      <FormModal<{ drawKind: 'digits' | 'kubera'; drawId: number }>
        open={sending}
        title="Send a published result"
        okText="Send"
        initialValues={{ drawKind: 'digits' }}
        onClose={() => setSending(false)}
        onSubmit={(v) => send.mutateAsync(v)}
      >
        {() => (
          <>
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 12 }}
              title="Only recipients who have not received this result yet get it."
            />
            <Form.Item name="drawKind" label="Game">
              <Select
                options={[
                  { value: 'digits', label: 'Digit lottery' },
                  { value: 'kubera', label: 'Kubera' },
                ]}
              />
            </Form.Item>
            <Form.Item name="drawId" label="Draw number (id)" rules={[{ required: true }]}>
              <InputNumber min={1} style={{ width: '100%' }} />
            </Form.Item>
          </>
        )}
      </FormModal>
    </>
  );
}

// ---------------------------------------------------------------------------
// A customer's history (account approval, deposits, withdrawals, transactions)
// ---------------------------------------------------------------------------

interface HistoryEvent {
  at: string;
  kind: 'account' | 'deposit' | 'withdrawal' | 'transaction';
  title: string;
  amount: string | null;
  status: string;
  reference: string | null;
  account: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
}

/** Approvals plan §3 (W3): everything that happened to the account, newest first, with who decided. */
export function CustomerHistory({ id }: { id: number }) {
  const history = useApi<{ from: string; to: string; events: HistoryEvent[] }>(`/admin/customers/${id}/history`);
  const data = history.data?.data;
  return (
    <div style={{ marginTop: 24 }}>
      <div className="subsection-title">History{data ? ` · ${date(data.from)} to ${date(data.to)}` : ''}</div>
      {history.error ? <ErrorAlert error={history.error} /> : null}
      <Table<HistoryEvent>
        rowKey={(e, i) => `${e.kind}-${e.reference ?? ''}-${e.at}-${i}`}
        size="small"
        loading={history.isLoading}
        dataSource={data?.events ?? []}
        pagination={{ pageSize: 10, hideOnSinglePage: true }}
        locale={{ emptyText: 'Nothing in the last 90 days' }}
        columns={[
          { title: 'When', dataIndex: 'at', render: (v: string) => dateTime(v) },
          {
            title: 'What',
            render: (_, e) => (
              <span>
                {e.title} <Tag>{e.status}</Tag>
                {e.account ? <div className="muted text-xs">{e.account}</div> : null}
              </span>
            ),
          },
          { title: 'Amount', dataIndex: 'amount', align: 'right', render: (v: string | null) => (v ? money(v) : '—') },
          {
            title: 'Decided by',
            render: (_, e) =>
              e.decidedBy ? (
                <span>
                  {e.decidedBy}
                  <div className="muted text-xs">{e.decidedAt ? dateTime(e.decidedAt) : ''}</div>
                </span>
              ) : (
                <span className="muted">—</span>
              ),
          },
        ]}
      />
    </div>
  );
}
