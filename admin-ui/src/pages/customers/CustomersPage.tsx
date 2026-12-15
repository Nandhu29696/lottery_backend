import { DeleteOutlined, DownloadOutlined, EditOutlined, UserOutlined, WalletOutlined } from '@ant-design/icons';
import {
  Alert,
  App,
  Avatar,
  Button,
  Card,
  Descriptions,
  Drawer,
  Form,
  Input,
  Segmented,
  Select,
  Skeleton,
  Space,
  Tag,
  Tooltip,
} from 'antd';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { download } from '../../api/client';
import { del, patch, useApi, useApiMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { FormModal, PageHeader } from '../../components/common';
import { DataTable } from '../../components/DataTable';
import { ErrorAlert } from '../../components/ErrorAlert';
import { useConfirm } from '../../components/useConfirm';
import { messageOf } from '../../lib/errors';
import { dateTime, money } from '../../lib/format';
import { CustomerHistory } from '../approvals/ApprovalsPages';
import { AmountInput } from '../games/PriceTablesPage';

export interface Customer {
  id: number;
  name: string;
  mobile: string;
  wallet: string;
  winnings: string;
  agentId: number | null;
  agentName: string | null;
  agentReferralCode: string | null;
  profileImageUrl: string | null;
}
/** GET /admin/inactive-customers: no wallet transaction or app sign-in for more than `days` days */
export interface InactiveCustomer {
  id: number;
  name: string;
  mobile: string;
  agentId: number | null;
  agentName: string | null;
  lastActivityAt: string | null;
  lastActivity: string | null;
  daysInactive: number | null;
}
export const INACTIVE_DAYS = 15;

/** Customers quiet for more than 15 days (owner 2026-12-14), with what they last did and when. */
function InactiveCustomersTable({ onOpen }: { onOpen: (id: number) => void }) {
  return (
    <>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        title={`Customers with no ticket, deposit, withdrawal or app sign-in for more than ${INACTIVE_DAYS} days. The ones who went quiet most recently are first.`}
      />
      <DataTable<InactiveCustomer>
        path="/admin/inactive-customers"
        rowKey="id"
        query={{ days: INACTIVE_DAYS }}
        emptyText={`Every customer was active in the last ${INACTIVE_DAYS} days`}
        columns={[
          {
            title: 'Customer',
            render: (_, c) => (
              <span>
                {c.name} <span className="muted">#{c.id}</span>
              </span>
            ),
          },
          { title: 'Mobile', dataIndex: 'mobile' },
          {
            title: 'Agent',
            render: (_, c) => (c.agentName ? <Tag>{c.agentName}</Tag> : <Tag color="default">No agent</Tag>),
          },
          {
            title: 'Last activity',
            render: (_, c) =>
              c.lastActivityAt ? (
                <span>
                  {dateTime(c.lastActivityAt)} <span className="muted">· {c.lastActivity}</span>
                </span>
              ) : (
                <span className="muted">No activity recorded</span>
              ),
          },
          {
            title: 'Days quiet',
            dataIndex: 'daysInactive',
            align: 'right',
            render: (v: number | null) =>
              v === null ? <span className="muted">—</span> : <Tag color={v > 30 ? 'red' : 'orange'}>{v} days</Tag>,
          },
          { title: '', align: 'right', render: (_, c) => <Button onClick={() => onOpen(c.id)}>Open</Button> },
        ]}
      />
    </>
  );
}

interface CustomerDetail extends Customer {
  bankAccount: { accountHolderName: string; accountNumber: string; ifsc: string; upiId: string | null } | null;
  totalWithdrawn: string;
  pendingWithdrawals: number;
  pendingDeposits: number;
}

function useAgents() {
  const { identity } = useAuth();
  return useApi<{ id: number; name: string }[]>(can(identity, ['agents.view']) ? '/admin/agents' : null, undefined, {
    staleTime: 60_000,
  });
}

/** One customer: balances, bank, edits, wallet change (approval for finance) and delete. */
function CustomerDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { identity } = useAuth();
  const { message } = App.useApp();
  const detail = useApi<CustomerDetail>(id ? `/admin/users/${id}` : null);
  const agents = useAgents();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);
  const refresh = ['/admin/users', '/admin/approvals', '/admin/dashboard'];
  const save = useApiMutation((body: Record<string, unknown>) => patch(`/admin/users/${id}`, body), {
    refresh,
    done: 'Customer saved',
    quiet: true,
  });
  const remove = useApiMutation(() => del(`/admin/users/${id}`), { refresh, quiet: true });
  const c = detail.data?.data;
  const canEdit = can(identity, ['customers.edit']);
  const canWallet = can(identity, ['customers.wallet']);
  const direct = can(identity, ['approvals.decide']);

  return (
    <Drawer
      open={id !== null}
      onClose={onClose}
      size="large"
      destroyOnHidden
      title={c ? c.name : 'Customer'}
      extra={
        c ? (
          <Space wrap>
            {canEdit ? (
              <Button icon={<EditOutlined />} onClick={() => setEditing(true)}>
                Edit
              </Button>
            ) : null}
            {canWallet ? (
              <Button icon={<WalletOutlined />} onClick={() => setWalletOpen(true)}>
                Change wallet
              </Button>
            ) : null}
            {can(identity, ['customers.delete']) ? (
              <Tooltip title={'Delete customer'}>
                <Button
                  danger
                  icon={<DeleteOutlined />}
                  aria-label="Delete customer"
                  onClick={() =>
                    confirm({
                      title: `Delete ${c.name}?`,
                      content:
                        'Refused while the customer has money or open deposit / withdrawal requests. The customer is signed out.',
                      okText: 'Delete',
                      danger: true,
                      done: 'Customer deleted',
                      action: async () => {
                        const r = await remove.mutateAsync(undefined);
                        onClose();
                        return r;
                      },
                    })
                  }
                />
              </Tooltip>
            ) : null}
          </Space>
        ) : null
      }
    >
      {detail.error ? <ErrorAlert error={detail.error} /> : null}
      {!c ? (
        detail.error ? null : (
          <Skeleton active />
        )
      ) : (
        <Space orientation="vertical" size={20} style={{ width: '100%' }}>
          <Space size={16}>
            <Avatar size={56} src={c.profileImageUrl ?? undefined} icon={<UserOutlined />} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 18 }}>{c.name}</div>
              <div className="muted">
                {c.mobile} · customer #{c.id}
              </div>
            </div>
          </Space>
          <div className="result-stats">
            <div>
              <span>Wallet</span>
              <b>{money(c.wallet)}</b>
            </div>
            <div>
              <span>Winnings</span>
              <b>{money(c.winnings)}</b>
            </div>
            <div>
              <span>Withdrawn so far</span>
              <b>{money(c.totalWithdrawn)}</b>
            </div>
          </div>
          {c.pendingDeposits || c.pendingWithdrawals ? (
            <Alert
              type="info"
              showIcon
              title={`${c.pendingDeposits} deposit and ${c.pendingWithdrawals} withdrawal request(s) waiting`}
            />
          ) : null}
          <Descriptions size="small" bordered column={1} title="Agent">
            <Descriptions.Item label="Agent">
              {c.agentName ? (
                `${c.agentName} (${c.agentReferralCode})`
              ) : (
                <span className="muted">No agent (admin prices)</span>
              )}
            </Descriptions.Item>
          </Descriptions>
          <Descriptions size="small" bordered column={1} title="Bank account">
            {c.bankAccount ? (
              <>
                <Descriptions.Item label="Holder">{c.bankAccount.accountHolderName}</Descriptions.Item>
                <Descriptions.Item label="Account">{c.bankAccount.accountNumber}</Descriptions.Item>
                <Descriptions.Item label="IFSC">{c.bankAccount.ifsc}</Descriptions.Item>
                <Descriptions.Item label="UPI">{c.bankAccount.upiId ?? '—'}</Descriptions.Item>
              </>
            ) : (
              <Descriptions.Item label="Bank">
                <span className="muted">Not added yet</span>
              </Descriptions.Item>
            )}
          </Descriptions>
        </Space>
      )}

      <FormModal<{ name: string; mobile: string; agentId: number }>
        open={editing}
        title="Edit customer"
        initialValues={c ? { name: c.name, mobile: c.mobile, agentId: c.agentId ?? 0 } : undefined}
        onClose={() => setEditing(false)}
        onSubmit={(v) => save.mutateAsync(v)}
      >
        {() => (
          <>
            <Form.Item name="name" label="Name" rules={[{ required: true, min: 2, max: 100 }]}>
              <Input />
            </Form.Item>
            <Form.Item
              name="mobile"
              label="Mobile (the customer signs in with it)"
              rules={[{ required: true }, { pattern: /^[6-9]\d{9}$/, message: '10 digits, starting 6–9' }]}
            >
              <Input maxLength={10} />
            </Form.Item>
            <Form.Item name="agentId" label="Agent" extra="Changing the agent changes the customer’s prices.">
              <Select
                options={[
                  { value: 0, label: 'No agent (admin prices)' },
                  ...(agents.data?.data ?? []).map((a) => ({ value: a.id, label: a.name })),
                ]}
              />
            </Form.Item>
          </>
        )}
      </FormModal>

      <FormModal<{ wallet: string; reason: string }>
        open={walletOpen}
        title="Change the wallet"
        okText={direct ? 'Change wallet' : 'Ask for approval'}
        initialValues={c ? { wallet: c.wallet } : undefined}
        onClose={() => setWalletOpen(false)}
        onSubmit={async (v) => {
          const r = await save.mutateAsync({ wallet: v.wallet, reason: v.reason });
          if (r.status === 202) message.info('The super admin approves the change before it is applied');
          return r;
        }}
      >
        {() => (
          <>
            {direct ? null : (
              <Alert
                type="info"
                showIcon
                style={{ marginBottom: 16 }}
                title="This change waits for super admin approval. When approved, the difference is added to the wallet as it is then."
              />
            )}
            <Form.Item label="Wallet now">
              <b>{money(c?.wallet)}</b>
            </Form.Item>
            <Form.Item name="wallet" label="New wallet" rules={[{ required: true }]}>
              <AmountInput />
            </Form.Item>
            <Form.Item
              name="reason"
              label="Reason (kept in the audit log)"
              rules={[{ required: true, min: 3, max: 200 }]}
            >
              <Input.TextArea rows={2} placeholder="e.g. refund of a failed recharge, ref …" />
            </Form.Item>
          </>
        )}
      </FormModal>
      {id ? <CustomerHistory id={id} /> : null}
    </Drawer>
  );
}

/** Customers (PHP User Management → User List). */
export function CustomersPage() {
  const [search, setSearch] = useState('');
  const [agentId, setAgentId] = useState<number | undefined>();
  const [open, setOpen] = useState<number | null>(null);
  const agents = useAgents();
  const { message } = App.useApp();
  // /customers?view=inactive (the dashboard alert links here)
  const [params, setParams] = useSearchParams();
  const inactive = params.get('view') === 'inactive';

  return (
    <>
      <PageHeader
        description="Everyone registered in the app. Open a customer to see balances and bank details, edit them, or change the wallet."
        actions={
          <Button
            icon={<DownloadOutlined />}
            onClick={() =>
              download('/admin/users.csv', { search: search || undefined, agentId }, 'customers.csv').catch(
                (e: unknown) => message.error(messageOf(e)),
              )
            }
          >
            Download CSV
          </Button>
        }
      />
      <Card className="panel-card" variant="borderless">
        <Segmented
          style={{ marginBottom: 16 }}
          value={inactive ? 'inactive' : 'all'}
          onChange={(v) => setParams(v === 'inactive' ? { view: 'inactive' } : {}, { replace: true })}
          options={[
            { value: 'all', label: 'All customers' },
            { value: 'inactive', label: `Inactive ${INACTIVE_DAYS}+ days` },
          ]}
        />
        {inactive ? (
          <InactiveCustomersTable onOpen={setOpen} />
        ) : (
          <>
            <Space wrap style={{ marginBottom: 16 }}>
              <Input.Search
                allowClear
                placeholder="Name or mobile"
                onSearch={(v) => setSearch(v.trim())}
                style={{ width: 260 }}
              />
              <Select
                allowClear
                placeholder="Any agent"
                value={agentId}
                onChange={setAgentId}
                style={{ width: 220 }}
                options={[
                  { value: 0, label: 'No agent' },
                  ...(agents.data?.data ?? []).map((a) => ({ value: a.id, label: a.name })),
                ]}
              />
            </Space>
            <DataTable<Customer>
              path="/admin/users"
              rowKey="id"
              query={{ search: search || undefined, agentId }}
              emptyText="No customers match"
              columns={[
                {
                  title: 'Customer',
                  render: (_, c) => (
                    <Space>
                      <Avatar size="small" src={c.profileImageUrl ?? undefined} icon={<UserOutlined />} />
                      <span>
                        {c.name} <span className="muted">#{c.id}</span>
                      </span>
                    </Space>
                  ),
                },
                { title: 'Mobile', dataIndex: 'mobile' },
                {
                  title: 'Agent',
                  render: (_, c) => (c.agentName ? <Tag>{c.agentName}</Tag> : <span className="muted">—</span>),
                },
                {
                  title: 'Wallet',
                  dataIndex: 'wallet',
                  align: 'right',
                  render: (v: string) => <span className="tabular">{money(v)}</span>,
                },
                {
                  title: 'Winnings',
                  dataIndex: 'winnings',
                  align: 'right',
                  render: (v: string) => <span className="tabular">{money(v)}</span>,
                },
                { title: '', align: 'right', render: (_, c) => <Button onClick={() => setOpen(c.id)}>Open</Button> },
              ]}
            />
          </>
        )}
      </Card>
      <CustomerDrawer id={open} onClose={() => setOpen(null)} />
    </>
  );
}
