import { BankOutlined, CheckOutlined, CloseOutlined, CopyOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Descriptions, Drawer, Input, Segmented, Skeleton, Space, Tag, Typography } from 'antd';
import { useState } from 'react';
import { put, useApi, useApiMutation } from '../../api/hooks';
import { PageHeader } from '../../components/common';
import { DataTable } from '../../components/DataTable';
import { ErrorAlert } from '../../components/ErrorAlert';
import { useConfirm } from '../../components/useConfirm';
import { dateTime, money } from '../../lib/format';

interface Withdrawal {
  id: number;
  reference: string;
  userId: number;
  customerName: string | null;
  amount: string;
  status: 'Pending' | 'Completed' | 'Failed';
  date: string;
  /** approvals plan §3: the bank account paid to */
  paidTo?: { holder: string; accountMasked: string; ifsc: string } | null;
  /** approvals plan §3: who decided and when (null while waiting; a note for decisions in the old panel) */
  decision?: {
    decision?: string;
    decidedAt?: string;
    decidedBy?: { type: string; id: string; name: string | null };
    /** set for decisions taken in the old panel */
    note?: string;
    /** owner 2026-12-14: how it was paid (method and reference), or why it failed */
    comment?: string | null;
  } | null;
}

interface Customer {
  id: number;
  name: string;
  mobile: string;
  wallet: string;
  winnings: string;
  totalWithdrawn: string;
  bankAccount: {
    accountHolderName: string;
    accountNumber: string;
    ifsc: string;
    upiId: string | null;
    email: string | null;
  } | null;
}

const STATUS_TAG: Record<Withdrawal['status'], { color: string; label: string }> = {
  Pending: { color: 'gold', label: 'To pay' },
  Completed: { color: 'success', label: 'Paid' },
  Failed: { color: 'error', label: 'Failed' },
};

/** Quick picks for the payment note; the reference is typed after them. */
const PAYMENT_METHODS = ['UPI', 'IMPS', 'NEFT', 'Bank transfer', 'Cash'];
const NOTE_MAX = 200;

const Copy = ({ text }: { text: string }) => (
  <Typography.Text copyable={{ text, icon: <CopyOutlined /> }} className="mono-number" style={{ fontWeight: 500 }}>
    {text}
  </Typography.Text>
);

/** Pay a withdrawal: the customer's bank details and balances, then complete or fail. */
function ReviewDrawer({ withdrawal, onClose }: { withdrawal: Withdrawal | null; onClose: () => void }) {
  const customer = useApi<Customer>(withdrawal ? `/admin/users/${withdrawal.userId}` : null);
  const confirm = useConfirm();
  // owner 2026-12-14: how the money was sent (method and reference); required to mark paid
  const [note, setNote] = useState('');
  const noteText = note.trim();
  const noteMissing = noteText.length < 3;
  const decide = useApiMutation(
    (v: { id: number; decision: 'complete' | 'fail'; note?: string }) =>
      put(`/admin/withdrawals/${v.id}`, { decision: v.decision, note: v.note || undefined }),
    { refresh: ['/admin/withdrawals', '/admin/dashboard', '/admin/transactions', '/admin/users'], quiet: true },
  );
  const c = customer.data?.data;
  const pending = withdrawal?.status === 'Pending';

  return (
    <Drawer
      open={withdrawal !== null}
      onClose={onClose}
      size="large"
      destroyOnHidden
      title={withdrawal ? `Withdrawal ${withdrawal.reference} · ${money(withdrawal.amount)}` : ''}
      extra={
        pending && withdrawal ? (
          <Space>
            <Button
              danger
              icon={<CloseOutlined />}
              onClick={() =>
                confirm({
                  title: 'Mark this withdrawal as failed?',
                  content: 'Nothing is deducted. Use this when the bank transfer could not be made.',
                  okText: 'Mark failed',
                  danger: true,
                  done: 'Withdrawal marked failed',
                  action: async () => {
                    const r = await decide.mutateAsync({ id: withdrawal.id, decision: 'fail', note: noteText });
                    onClose();
                    return r;
                  },
                })
              }
            >
              Failed
            </Button>
            <Button
              type="primary"
              icon={<CheckOutlined />}
              disabled={!c?.bankAccount || noteMissing}
              title={noteMissing ? 'Write how it was paid first' : undefined}
              onClick={() =>
                confirm({
                  title: `Mark ${money(withdrawal.amount)} as paid?`,
                  content: (
                    <>
                      Confirm only after the transfer is done. The amount is deducted from the customer’s winnings
                      first, then from the wallet.
                      <div style={{ marginTop: 8 }}>
                        Payment note: <b>{noteText}</b>
                      </div>
                    </>
                  ),
                  okText: 'Mark paid',
                  done: 'Withdrawal completed',
                  action: async () => {
                    const r = await decide.mutateAsync({ id: withdrawal.id, decision: 'complete', note: noteText });
                    onClose();
                    return r;
                  },
                })
              }
            >
              Paid
            </Button>
          </Space>
        ) : null
      }
    >
      {customer.error ? (
        <>
          <ErrorAlert error={customer.error} />
          <Alert
            type="warning"
            showIcon
            style={{ marginTop: 12 }}
            title="Without the customer and their bank account this request cannot be paid. Mark it failed so it leaves the list."
          />
        </>
      ) : !c ? (
        <Skeleton active />
      ) : (
        <>
          <Descriptions title="Customer" size="small" column={2} bordered>
            <Descriptions.Item label="Name">{c.name}</Descriptions.Item>
            <Descriptions.Item label="Mobile">{c.mobile}</Descriptions.Item>
            <Descriptions.Item label="Winnings">{money(c.winnings)}</Descriptions.Item>
            <Descriptions.Item label="Wallet">{money(c.wallet)}</Descriptions.Item>
            <Descriptions.Item label="Withdrawn so far" span={2}>
              {money(c.totalWithdrawn)}
            </Descriptions.Item>
          </Descriptions>
          <div style={{ height: 20 }} />
          {c.bankAccount ? (
            <Descriptions
              title={
                <span>
                  <BankOutlined /> Pay to
                </span>
              }
              size="small"
              column={1}
              bordered
            >
              <Descriptions.Item label="Account holder">{c.bankAccount.accountHolderName}</Descriptions.Item>
              <Descriptions.Item label="Account number">
                <Copy text={c.bankAccount.accountNumber} />
              </Descriptions.Item>
              <Descriptions.Item label="IFSC">
                <Copy text={c.bankAccount.ifsc} />
              </Descriptions.Item>
              {c.bankAccount.upiId ? (
                <Descriptions.Item label="UPI">
                  <Copy text={c.bankAccount.upiId} />
                </Descriptions.Item>
              ) : null}
              <Descriptions.Item label="Amount">
                <b style={{ fontSize: 18 }}>{money(withdrawal?.amount)}</b>
              </Descriptions.Item>
            </Descriptions>
          ) : (
            <Alert type="warning" showIcon title="This customer has no bank account on file — it cannot be paid." />
          )}
          <div style={{ height: 20 }} />
          {pending ? (
            <div>
              <Typography.Title level={5} style={{ marginTop: 0 }}>
                Payment note
              </Typography.Title>
              <Space size={4} wrap style={{ marginBottom: 8 }}>
                {PAYMENT_METHODS.map((m) => (
                  <Tag.CheckableTag
                    key={m}
                    checked={noteText.startsWith(m)}
                    onChange={() =>
                      setNote((n) => `${m} · ${n.replace(/^[^·]*·\s*/, '').trimStart()}`.slice(0, NOTE_MAX))
                    }
                  >
                    {m}
                  </Tag.CheckableTag>
                ))}
              </Space>
              <Input.TextArea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={NOTE_MAX}
                showCount
                autoSize={{ minRows: 2, maxRows: 4 }}
                placeholder="How it was paid and the reference, e.g. UPI · ref 412345678901 from the HDFC account"
                status={note && noteMissing ? 'error' : undefined}
              />
              <Typography.Text type="secondary" className="text-xs">
                Required to mark it paid. When marking failed, write the reason here (optional).
              </Typography.Text>
            </div>
          ) : withdrawal ? (
            <Descriptions title="Decision" size="small" column={1} bordered>
              <Descriptions.Item label="Status">
                <Tag color={STATUS_TAG[withdrawal.status].color}>{STATUS_TAG[withdrawal.status].label}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Decided by">
                {withdrawal.decision?.decidedBy
                  ? `${withdrawal.decision.decidedBy.name ?? `${withdrawal.decision.decidedBy.type} ${withdrawal.decision.decidedBy.id}`}${
                      withdrawal.decision.decidedAt ? ` · ${dateTime(withdrawal.decision.decidedAt)}` : ''
                    }`
                  : (withdrawal.decision?.note ?? '—')}
              </Descriptions.Item>
              <Descriptions.Item label={withdrawal.status === 'Failed' ? 'Reason' : 'Payment note'}>
                {withdrawal.decision?.comment ?? <span className="muted">No note recorded</span>}
              </Descriptions.Item>
            </Descriptions>
          ) : null}
        </>
      )}
    </Drawer>
  );
}

/** Withdrawal requests (PHP "Withdraw Request List"). */
export function WithdrawalsPage() {
  const [status, setStatus] = useState<Withdrawal['status'] | 'all'>('Pending');
  const [open, setOpen] = useState<Withdrawal | null>(null);
  return (
    <>
      <PageHeader description="Pay the customer by bank transfer, then mark the request as paid. Open a request to see the bank details and balances." />
      <Card className="panel-card" variant="borderless">
        <Segmented
          value={status}
          onChange={(v) => setStatus(v as typeof status)}
          options={[
            { label: 'To pay', value: 'Pending' },
            { label: 'Paid', value: 'Completed' },
            { label: 'Failed', value: 'Failed' },
            { label: 'All', value: 'all' },
          ]}
          style={{ marginBottom: 16 }}
        />
        <DataTable<Withdrawal>
          path="/admin/withdrawals"
          rowKey="id"
          query={{ status: status === 'all' ? undefined : status }}
          emptyText={status === 'Pending' ? 'Nothing to pay — all caught up.' : 'No withdrawals here'}
          columns={[
            { title: 'Requested', className: 'nowrap', dataIndex: 'date', render: dateTime },
            {
              title: 'Reference',
              dataIndex: 'reference',
              render: (r: string) => (
                <span className="mono-number" style={{ fontWeight: 500 }}>
                  {r}
                </span>
              ),
            },
            {
              title: 'Customer',
              render: (_, w) => (
                <span>
                  {w.customerName ?? '—'} <span className="muted">#{w.userId}</span>
                </span>
              ),
            },
            {
              title: 'Amount',
              dataIndex: 'amount',
              align: 'right',
              render: (v: string) => <b className="tabular">{money(v)}</b>,
            },
            {
              title: 'Paid to',
              render: (_: unknown, w: Withdrawal) =>
                w.paidTo ? (
                  <span>
                    {w.paidTo.holder}
                    <div className="muted text-xs">
                      {w.paidTo.accountMasked} · {w.paidTo.ifsc}
                    </div>
                  </span>
                ) : (
                  <span className="muted">No bank account</span>
                ),
            },
            {
              title: 'Status',
              dataIndex: 'status',
              render: (s: Withdrawal['status']) => <Tag color={STATUS_TAG[s].color}>{STATUS_TAG[s].label}</Tag>,
            },
            {
              title: 'Decided by',
              render: (_: unknown, r: Withdrawal) =>
                r.decision?.decidedBy ? (
                  <span>
                    {r.decision.decidedBy.name ?? `${r.decision.decidedBy.type} ${r.decision.decidedBy.id}`}
                    <div className="muted text-xs">{r.decision.decidedAt ? dateTime(r.decision.decidedAt) : ''}</div>
                  </span>
                ) : r.decision?.note ? (
                  <span className="muted text-xs">{r.decision.note}</span>
                ) : (
                  <span className="muted">—</span>
                ),
            },
            {
              title: 'Payment note',
              render: (_: unknown, r: Withdrawal) =>
                r.decision?.comment ? (
                  <span className="text-xs">{r.decision.comment}</span>
                ) : r.status === 'Pending' ? null : (
                  <span className="muted">—</span>
                ),
            },
            {
              title: '',
              className: 'nowrap',
              align: 'right',
              render: (_, w) => (
                <Button type={w.status === 'Pending' ? 'primary' : 'default'} onClick={() => setOpen(w)}>
                  {w.status === 'Pending' ? 'Review and pay' : 'Details'}
                </Button>
              ),
            },
          ]}
        />
      </Card>
      <ReviewDrawer key={open?.id ?? 0} withdrawal={open} onClose={() => setOpen(null)} />
    </>
  );
}
