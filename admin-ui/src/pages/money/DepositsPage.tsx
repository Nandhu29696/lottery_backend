import { CheckOutlined, CloseOutlined, DownloadOutlined, FileImageOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Drawer, Empty, Segmented, Space, Spin, Tag, Tooltip } from 'antd';
import { useEffect, useState } from 'react';
import { fetchFile } from '../../api/client';
import { put, useApi, useApiMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { PageHeader } from '../../components/common';
import { DataTable } from '../../components/DataTable';
import { ErrorAlert } from '../../components/ErrorAlert';
import { useConfirm } from '../../components/useConfirm';
import { dateTime, money } from '../../lib/format';

interface Deposit {
  id: number;
  userId: number;
  customerName: string | null;
  payerName: string;
  amount: string;
  upiTransactionId: string;
  accountId: number;
  hasProof: boolean;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: string;
}

const STATUS_TAG: Record<Deposit['status'], { color: string; label: string }> = {
  pending: { color: 'gold', label: 'Waiting' },
  accepted: { color: 'success', label: 'Accepted' },
  rejected: { color: 'error', label: 'Rejected' },
};

/** The payment screenshot, fetched with the sign-in token (proofs are never public). */
function ProofViewer({ deposit, onClose }: { deposit: Deposit | null; onClose: () => void }) {
  const [state, setState] = useState<{ url: string; type: string } | { error: unknown } | null>(null);
  useEffect(() => {
    if (!deposit) return;
    let url = '';
    setState(null);
    fetchFile(`/admin/deposits/${deposit.id}/proof`)
      .then((blob) => {
        url = URL.createObjectURL(blob);
        setState({ url, type: blob.type });
      })
      .catch((error: unknown) => setState({ error }));
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [deposit]);

  return (
    <Drawer
      open={deposit !== null}
      onClose={onClose}
      title={deposit ? `Payment proof · ${money(deposit.amount)} from ${deposit.payerName}` : ''}
      size="large"
      destroyOnHidden
    >
      {deposit ? (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title={`UPI reference ${deposit.upiTransactionId}`}
          description="Check the amount, the date and this reference against the bank statement before accepting."
        />
      ) : null}
      {!state ? (
        <Spin />
      ) : 'error' in state ? (
        <ErrorAlert error={state.error} />
      ) : state.type.startsWith('image/') ? (
        <img
          src={state.url}
          alt="Payment screenshot"
          style={{ maxWidth: '100%', borderRadius: 12, border: '1px solid #e8ebf2' }}
        />
      ) : (
        <Empty description="This proof is a document">
          <Button icon={<DownloadOutlined />} href={state.url} download={`deposit-${deposit?.id}-proof`}>
            Download proof
          </Button>
        </Empty>
      )}
    </Drawer>
  );
}

/** Deposit requests (PHP "Request List"): accept credits the requested amount to the wallet. */
export function DepositsPage() {
  const { identity } = useAuth();
  const [status, setStatus] = useState<Deposit['status'] | 'all'>('pending');
  const [proof, setProof] = useState<Deposit | null>(null);
  const confirm = useConfirm();
  const accounts = useApi<{ id: number; name: string; upiId: string }[]>(
    can(identity, ['payment_accounts.manage']) ? '/admin/payment-accounts' : null,
  );
  const accountName = new Map((accounts.data?.data ?? []).map((a) => [a.id, `${a.name} · ${a.upiId}`]));
  const decide = useApiMutation(
    (v: { id: number; decision: 'accept' | 'reject' }) => put(`/admin/deposits/${v.id}`, { decision: v.decision }),
    {
      refresh: ['/admin/deposits', '/admin/dashboard', '/admin/transactions'],
      quiet: true,
    },
  );

  return (
    <>
      <PageHeader description="Customers pay by UPI and upload a screenshot. Accept only after the money has arrived: accepting credits the amount to the customer’s wallet at once." />
      <Card className="panel-card" variant="borderless">
        <Segmented
          value={status}
          onChange={(v) => setStatus(v as typeof status)}
          options={[
            { label: 'Waiting', value: 'pending' },
            { label: 'Accepted', value: 'accepted' },
            { label: 'Rejected', value: 'rejected' },
            { label: 'All', value: 'all' },
          ]}
          style={{ marginBottom: 16 }}
        />
        <DataTable<Deposit>
          path="/admin/deposits"
          rowKey="id"
          query={{ status: status === 'all' ? undefined : status }}
          emptyText={status === 'pending' ? 'No deposits are waiting — all caught up.' : 'No deposits here'}
          columns={[
            { title: 'Requested', dataIndex: 'createdAt', render: dateTime },
            {
              title: 'Customer',
              render: (_, d) => (
                <span>
                  {d.customerName ?? '—'} <span className="muted">#{d.userId}</span>
                </span>
              ),
            },
            { title: 'Paid by', dataIndex: 'payerName' },
            {
              title: 'Amount',
              dataIndex: 'amount',
              align: 'right',
              render: (v: string) => <b className="tabular">{money(v)}</b>,
            },
            {
              title: 'UPI reference',
              dataIndex: 'upiTransactionId',
              render: (v: string) => (
                <span className="mono-number" style={{ fontWeight: 500 }}>
                  {v}
                </span>
              ),
            },
            {
              title: 'Paid into',
              dataIndex: 'accountId',
              render: (id: number) => accountName.get(id) ?? <span className="muted">Account #{id}</span>,
            },
            {
              title: 'Status',
              dataIndex: 'status',
              render: (s: Deposit['status']) => <Tag color={STATUS_TAG[s].color}>{STATUS_TAG[s].label}</Tag>,
            },
            {
              title: '',
              align: 'right',
              render: (_, d) => (
                <Space size={4}>
                  <Tooltip title={d.hasProof ? 'See the payment proof' : 'No proof uploaded'}>
                    <Button
                      icon={<FileImageOutlined />}
                      disabled={!d.hasProof}
                      onClick={() => setProof(d)}
                      aria-label="Payment proof"
                    />
                  </Tooltip>
                  {d.status === 'pending' ? (
                    <>
                      <Button
                        type="primary"
                        icon={<CheckOutlined />}
                        onClick={() =>
                          confirm({
                            title: `Accept ${money(d.amount)}?`,
                            content: `${money(d.amount)} is added to the wallet of ${d.customerName ?? `customer #${d.userId}`} now. UPI reference ${d.upiTransactionId}.`,
                            okText: 'Accept and credit',
                            done: 'Deposit accepted — wallet credited',
                            action: () => decide.mutateAsync({ id: d.id, decision: 'accept' }),
                          })
                        }
                      >
                        Accept
                      </Button>
                      <Button
                        danger
                        icon={<CloseOutlined />}
                        onClick={() =>
                          confirm({
                            title: 'Reject this deposit?',
                            content: `Nothing is credited. Reject when the money of reference ${d.upiTransactionId} has not arrived.`,
                            okText: 'Reject',
                            danger: true,
                            done: 'Deposit rejected',
                            action: () => decide.mutateAsync({ id: d.id, decision: 'reject' }),
                          })
                        }
                      >
                        Reject
                      </Button>
                    </>
                  ) : null}
                </Space>
              ),
            },
          ]}
        />
      </Card>
      <ProofViewer deposit={proof} onClose={() => setProof(null)} />
    </>
  );
}
