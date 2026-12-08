import { CheckOutlined, CloseOutlined, RollbackOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Form,
  Input,
  Modal,
  Segmented,
  Select,
  Space,
  Spin,
  Tag,
  Typography,
} from 'antd';
import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { post, useApi, useApiMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { PageHeader } from '../../components/common';
import { DataTable } from '../../components/DataTable';
import { ErrorAlert } from '../../components/ErrorAlert';
import { applyFieldErrors } from '../../lib/errors';
import { count, dateTime, money } from '../../lib/format';

type ApprovalType = 'result.declare.digits' | 'result.declare.kubera' | 'customer.wallet_adjust';
type Status = 'pending' | 'approved' | 'rejected' | 'cancelled';

interface Approval {
  id: number;
  type: ApprovalType;
  status: Status;
  entity: { type: string; id: string | null } | null;
  payload: {
    drawId?: number;
    winningNumber?: string;
    numbers?: Record<string, string>;
    userId?: number;
    fromWallet?: string;
    toWallet?: string;
  };
  reason: string | null;
  requestedBy: { type: string; id: number };
  requestedAt: string;
  decidedBy: { type: string; id: number } | null;
  decidedAt: string | null;
  decisionNote: string | null;
  result: Record<string, string | number> | null;
}

const TYPE_LABEL: Record<ApprovalType, string> = {
  'result.declare.digits': 'Digit result',
  'result.declare.kubera': 'Kubera result',
  'customer.wallet_adjust': 'Wallet change',
};
const STATUS_TAG: Record<Status, { color: string; label: string }> = {
  pending: { color: 'gold', label: 'Waiting' },
  approved: { color: 'success', label: 'Approved' },
  rejected: { color: 'error', label: 'Rejected' },
  cancelled: { color: 'default', label: 'Withdrawn' },
};

const resultValue = (a: Approval) => a.payload.winningNumber ?? Object.values(a.payload.numbers ?? {}).join('');
const walletChange = (a: Approval) => {
  const delta = Number(a.payload.toWallet ?? 0) - Number(a.payload.fromWallet ?? 0);
  return `${delta >= 0 ? '+' : '−'}${money(Math.abs(delta).toFixed(2))}`;
};

/** What the request asks for, in one line. */
function Summary({ a }: { a: Approval }) {
  if (a.type === 'customer.wallet_adjust') {
    return (
      <span>
        Customer #{a.payload.userId}: wallet {money(a.payload.fromWallet)} → {money(a.payload.toWallet)}{' '}
        <b>({walletChange(a)})</b>
      </span>
    );
  }
  return (
    <span>
      Draw #{a.payload.drawId}: declare <b className="mono-number">{resultValue(a)}</b>
    </span>
  );
}

/** Approve dialog: for results the payout preview, for wallet changes how the difference is applied. */
function ApproveDialog({ approval, onClose }: { approval: Approval | null; onClose: () => void }) {
  const [form] = Form.useForm<{ note?: string }>();
  const [preview, setPreview] = useState<Record<string, string | number> | { error: unknown } | null>(null);
  const approve = useApiMutation(
    (v: { id: number; note?: string }) => post(`/admin/approvals/${v.id}/approve`, { note: v.note }),
    {
      refresh: ['/admin/approvals', '/admin/dashboard', '/admin/draws', '/admin/kubera-draws', '/admin/users'],
      done: 'Approved and done',
      quiet: true,
    },
  );
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    setPreview(null);
    setError(null);
    form.resetFields();
    if (!approval || approval.type === 'customer.wallet_adjust') return;
    const kubera = approval.type === 'result.declare.kubera';
    api<Record<string, string | number>>(
      `${kubera ? '/admin/kubera-draws' : '/admin/draws'}/${approval.payload.drawId}/result/preview`,
      { query: kubera ? { numbers: resultValue(approval) } : { winningNumber: resultValue(approval) } },
    )
      .then((r) => setPreview(r.data))
      .catch((e: unknown) => setPreview({ error: e }));
  }, [approval, form]);

  return (
    <Modal
      open={approval !== null}
      title={approval ? `Approve: ${TYPE_LABEL[approval.type]}` : ''}
      okText="Approve and run"
      confirmLoading={approve.isPending}
      onCancel={onClose}
      destroyOnHidden
      width={560}
      onOk={async () => {
        if (!approval) return;
        setError(null);
        try {
          await approve.mutateAsync({ id: approval.id, note: form.getFieldValue('note') || undefined });
          onClose();
        } catch (e) {
          setError(e);
        }
      }}
    >
      {approval ? (
        <>
          <Typography.Paragraph>
            <Summary a={approval} />
          </Typography.Paragraph>
          {approval.type === 'customer.wallet_adjust' ? (
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 12 }}
              title={`The difference (${walletChange(approval)}) is applied to the wallet as it is now, so purchases made since the request are kept.`}
            />
          ) : !preview ? (
            <Spin />
          ) : 'error' in preview ? (
            <ErrorAlert error={preview.error} />
          ) : (
            <Descriptions size="small" bordered column={2} style={{ marginBottom: 12 }}>
              <Descriptions.Item label="Winning tickets">{count(Number(preview.winningLines))}</Descriptions.Item>
              <Descriptions.Item label="Customers">{count(Number(preview.winningUsers))}</Descriptions.Item>
              <Descriptions.Item label="Winnings">{money(String(preview.totalWinnings))}</Descriptions.Item>
              <Descriptions.Item label="Credited">
                <b>{money(String(preview.netToCustomers))}</b>
              </Descriptions.Item>
            </Descriptions>
          )}
          {approval.reason ? (
            <Typography.Paragraph type="secondary">Reason given: {approval.reason}</Typography.Paragraph>
          ) : null}
          <Form form={form} layout="vertical">
            <Form.Item name="note" label="Note (optional)" rules={[{ max: 255 }]}>
              <Input placeholder="e.g. checked against the draw sheet" />
            </Form.Item>
          </Form>
          {error ? <ErrorAlert error={error} title="Not approved — the request stays waiting" /> : null}
        </>
      ) : null}
    </Modal>
  );
}

function RejectDialog({ approval, onClose }: { approval: Approval | null; onClose: () => void }) {
  const [form] = Form.useForm<{ note: string }>();
  const reject = useApiMutation(
    (v: { id: number; note: string }) => post(`/admin/approvals/${v.id}/reject`, { note: v.note }),
    {
      refresh: ['/admin/approvals', '/admin/dashboard'],
      done: 'Request rejected',
      quiet: true,
    },
  );
  return (
    <Modal
      open={approval !== null}
      title="Reject this request?"
      okText="Reject"
      okButtonProps={{ danger: true }}
      confirmLoading={reject.isPending}
      onCancel={onClose}
      destroyOnHidden
      onOk={async () => {
        if (!approval) return;
        const { note } = await form.validateFields();
        try {
          await reject.mutateAsync({ id: approval.id, note });
          onClose();
        } catch (e) {
          applyFieldErrors(form, e);
        }
      }}
    >
      {approval ? (
        <Typography.Paragraph>
          <Summary a={approval} />
        </Typography.Paragraph>
      ) : null}
      <Form form={form} layout="vertical">
        <Form.Item name="note" label="Reason (shown to the requester)" rules={[{ required: true, min: 3, max: 255 }]}>
          <Input.TextArea rows={3} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

/** Requests waiting for the super admin: result declarations by managers, wallet changes by finance. */
export function ApprovalsPage() {
  const { identity } = useAuth();
  const decider = can(identity, ['approvals.decide']);
  const [status, setStatus] = useState<Status | 'all'>('pending');
  const [type, setType] = useState<ApprovalType | undefined>();
  const [approving, setApproving] = useState<Approval | null>(null);
  const [rejecting, setRejecting] = useState<Approval | null>(null);
  const staff = useApi<{ type: string; id: number; name: string }[]>(
    can(identity, ['staff.manage']) ? '/admin/staff' : null,
  );
  const names = new Map((staff.data?.data ?? []).map((s) => [`${s.type}:${s.id}`, s.name]));
  const cancel = useApiMutation((id: number) => post(`/admin/approvals/${id}/cancel`), {
    refresh: ['/admin/approvals'],
    done: 'Request withdrawn',
  });
  const who = (p: { type: string; id: number }) =>
    identity && p.type === identity.type && p.id === identity.id
      ? 'You'
      : (names.get(`${p.type}:${p.id}`) ?? `${p.type === 'admin' ? 'Admin' : 'Staff'} #${p.id}`);

  return (
    <>
      <PageHeader
        description={
          decider
            ? 'Result declarations by managers and wallet changes by finance wait here. Approving runs the action at once; if it can no longer be done (for example the result was declared meanwhile) the request stays waiting.'
            : 'Your requests that need super admin approval. You can withdraw a request while it is waiting.'
        }
      />
      <Card className="panel-card" variant="borderless">
        <Space wrap style={{ marginBottom: 16 }}>
          <Segmented
            value={status}
            onChange={(v) => setStatus(v as typeof status)}
            options={[
              { label: 'Waiting', value: 'pending' },
              { label: 'Approved', value: 'approved' },
              { label: 'Rejected', value: 'rejected' },
              { label: 'Withdrawn', value: 'cancelled' },
              { label: 'All', value: 'all' },
            ]}
          />
          <Select
            allowClear
            placeholder="Any request"
            value={type}
            onChange={setType}
            style={{ width: 180 }}
            options={(Object.keys(TYPE_LABEL) as ApprovalType[]).map((t) => ({ value: t, label: TYPE_LABEL[t] }))}
          />
        </Space>
        <DataTable<Approval>
          path="/admin/approvals"
          rowKey="id"
          query={{ status: status === 'all' ? undefined : status, type }}
          emptyText={status === 'pending' ? 'Nothing is waiting for approval.' : 'No requests here'}
          columns={[
            { title: 'Asked', className: 'nowrap', dataIndex: 'requestedAt', render: dateTime },
            { title: 'Request', dataIndex: 'type', render: (t: ApprovalType) => <Tag>{TYPE_LABEL[t]}</Tag> },
            { title: 'What', render: (_, a) => <Summary a={a} /> },
            {
              title: 'Reason',
              dataIndex: 'reason',
              render: (r: string | null) => r ?? <span className="muted">—</span>,
            },
            { title: 'By', render: (_, a) => who(a.requestedBy) },
            {
              title: 'Status',
              render: (_, a) => (
                <span>
                  <Tag color={STATUS_TAG[a.status].color}>{STATUS_TAG[a.status].label}</Tag>
                  {a.decidedBy ? (
                    <div className="muted" style={{ fontSize: 12 }}>
                      {who(a.decidedBy)} · {dateTime(a.decidedAt)}
                      {a.decisionNote ? ` · “${a.decisionNote}”` : ''}
                    </div>
                  ) : null}
                </span>
              ),
            },
            {
              title: '',
              className: 'nowrap',
              align: 'right',
              render: (_, a) =>
                a.status !== 'pending' ? null : (
                  <Space size={4}>
                    {decider && who(a.requestedBy) !== 'You' ? (
                      <>
                        <Button type="primary" icon={<CheckOutlined />} onClick={() => setApproving(a)}>
                          Approve
                        </Button>
                        <Button danger icon={<CloseOutlined />} onClick={() => setRejecting(a)}>
                          Reject
                        </Button>
                      </>
                    ) : null}
                    {who(a.requestedBy) === 'You' ? (
                      <Button
                        icon={<RollbackOutlined />}
                        loading={cancel.isPending}
                        onClick={() => cancel.mutate(a.id)}
                      >
                        Withdraw
                      </Button>
                    ) : null}
                  </Space>
                ),
            },
          ]}
        />
      </Card>
      <ApproveDialog approval={approving} onClose={() => setApproving(null)} />
      <RejectDialog approval={rejecting} onClose={() => setRejecting(null)} />
    </>
  );
}
