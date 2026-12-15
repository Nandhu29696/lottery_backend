import { DeleteOutlined, EditOutlined, KeyOutlined, PlusOutlined } from '@ant-design/icons';
import {
  App,
  Button,
  Card,
  Col,
  Descriptions,
  Drawer,
  Empty,
  Form,
  Input,
  InputNumber,
  Row,
  Select,
  Skeleton,
  Space,
  Switch,
  Tabs,
  Tag,
  Typography,
  Tooltip,
} from 'antd';
import { Table } from '../../components/ExcelTable';
import { useState } from 'react';
import { api } from '../../api/client';
import { del, patch, post, useApi, useApiMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { FormModal, PageHeader, useBrands } from '../../components/common';
import { DataTable } from '../../components/DataTable';
import { ErrorAlert } from '../../components/ErrorAlert';
import { useConfirm } from '../../components/useConfirm';
import { count, date, money } from '../../lib/format';
import type { Customer } from '../customers/CustomersPage';
import { AmountInput, PriceComparison, type PriceTable } from '../games/PriceTablesPage';
import { clientPaging } from '../../components/paging';

interface Agent {
  id: number;
  name: string;
  phone: string;
  email: string;
  username: string;
  referralCode: string;
  status: 'active' | 'inactive';
  createdAt: string;
  customers: number;
  totalSales: string;
  commissionBalance: string;
}
interface DigitRule {
  subCategoryId: number;
  com1d: string;
  com2d: string;
  winCom1d: string;
  winCom2d: string;
  tiers3d: {
    priceSelectionId: number;
    label: string;
    ticketCom: string;
    winAbcCom: number;
    winBcCom: number;
    winCCom: number;
  }[];
  tiers4d: {
    priceSelectionId: number;
    label: string;
    ticketCom: string;
    winAbcdCom: number;
    winBcdCom: number;
    winCdCom: number;
    winDCom: number;
  }[];
}
interface Commissions {
  digits: DigitRule[];
  kubera: { id: number; subCategoryId: number; ticketCommission: string; winCommission: string }[];
}

const winRule = [{ type: 'integer' as const, min: 0, message: 'Whole rupees' }];

/** Digit commission rules of one lottery: 1D / 2D and each 3D / 4D tier of the agent's own price table. */
function DigitRuleModal(props: {
  agentId: number;
  subCategoryId: number | null;
  rule: DigitRule | null;
  onClose: () => void;
}) {
  const brands = useBrands('digits');
  const [brand, setBrand] = useState<number | null>(null);
  const subCategoryId = props.subCategoryId ?? brand;
  const tables = useApi<PriceTable[]>(subCategoryId ? '/admin/price-tables' : null, {
    agentId: props.agentId,
    subCategoryId: subCategoryId ?? undefined,
  });
  const table = tables.data?.data[0];
  // owner 2026-12-14: the admin price next to the agent's customer price, so the two are not confused
  const adminTables = useApi<PriceTable[]>(subCategoryId ? '/admin/price-tables' : null, {
    agentId: 0,
    subCategoryId: subCategoryId ?? undefined,
  });
  const adminTable = adminTables.data?.data[0];
  const save = useApiMutation(
    (body: Record<string, unknown>) =>
      api(`/admin/agents/${props.agentId}/commissions/digits/${subCategoryId}`, { method: 'PUT', body }),
    {
      refresh: [`/admin/agents/${props.agentId}`],
      done: 'Commission rules saved',
      quiet: true,
    },
  );
  const r = props.rule;
  const { message } = App.useApp();

  return (
    <FormModal<Record<string, unknown>>
      open
      title={props.subCategoryId ? 'Digit commission rules' : 'Add digit commission rules'}
      width={760}
      initialValues={
        r
          ? {
              com1d: r.com1d,
              com2d: r.com2d,
              winCom1d: r.winCom1d,
              winCom2d: r.winCom2d,
              ...Object.fromEntries(
                r.tiers3d.flatMap((t) => [
                  [`t3_${t.priceSelectionId}_ticket`, t.ticketCom],
                  [`t3_${t.priceSelectionId}_abc`, t.winAbcCom],
                  [`t3_${t.priceSelectionId}_bc`, t.winBcCom],
                  [`t3_${t.priceSelectionId}_c`, t.winCCom],
                ]),
              ),
              ...Object.fromEntries(
                r.tiers4d.flatMap((t) => [
                  [`t4_${t.priceSelectionId}_ticket`, t.ticketCom],
                  [`t4_${t.priceSelectionId}_abcd`, t.winAbcdCom],
                  [`t4_${t.priceSelectionId}_bcd`, t.winBcdCom],
                  [`t4_${t.priceSelectionId}_cd`, t.winCdCom],
                  [`t4_${t.priceSelectionId}_d`, t.winDCom],
                ]),
              ),
            }
          : { com1d: '0', com2d: '0', winCom1d: '0', winCom2d: '0' }
      }
      onClose={() => {
        setBrand(null);
        props.onClose();
      }}
      onSubmit={(v) => {
        if (!subCategoryId) {
          message.warning('Choose a lottery');
          return Promise.reject(new Error('lottery missing'));
        }
        const value = (k: string) => v[k];
        const tiers3d = (table?.tiers3d ?? [])
          .filter(
            (t) =>
              value(`t3_${t.id}_ticket`) !== undefined &&
              value(`t3_${t.id}_ticket`) !== null &&
              value(`t3_${t.id}_ticket`) !== '',
          )
          .map((t) => ({
            priceSelectionId: t.id,
            ticketCom: value(`t3_${t.id}_ticket`),
            winAbcCom: value(`t3_${t.id}_abc`) ?? 0,
            winBcCom: value(`t3_${t.id}_bc`) ?? 0,
            winCCom: value(`t3_${t.id}_c`) ?? 0,
          }));
        const tiers4d = (table?.tiers4d ?? [])
          .filter(
            (t) =>
              value(`t4_${t.id}_ticket`) !== undefined &&
              value(`t4_${t.id}_ticket`) !== null &&
              value(`t4_${t.id}_ticket`) !== '',
          )
          .map((t) => ({
            priceSelectionId: t.id,
            ticketCom: value(`t4_${t.id}_ticket`),
            winAbcdCom: value(`t4_${t.id}_abcd`) ?? 0,
            winBcdCom: value(`t4_${t.id}_bcd`) ?? 0,
            winCdCom: value(`t4_${t.id}_cd`) ?? 0,
            winDCom: value(`t4_${t.id}_d`) ?? 0,
          }));
        return save.mutateAsync({
          com1d: v.com1d,
          com2d: v.com2d,
          winCom1d: v.winCom1d,
          winCom2d: v.winCom2d,
          tiers3d,
          tiers4d,
        });
      }}
    >
      {() => (
        <>
          {props.subCategoryId === null ? (
            <Form.Item label="Lottery" required>
              <Select
                placeholder="Choose a lottery"
                value={brand ?? undefined}
                onChange={setBrand}
                options={(brands.data?.data ?? []).map((b) => ({ value: b.id, label: b.name }))}
              />
            </Form.Item>
          ) : null}
          <Typography.Paragraph type="secondary">
            Ticket commission is paid on every ticket sold; win commission is taken from a winning ticket’s prize (as in
            PHP). These are the agent’s earnings, not prices: what customers pay is set under Ticket prices.
          </Typography.Paragraph>
          {table ? (
            <div style={{ marginBottom: 16 }}>
              <Typography.Text strong>Prices of this lottery</Typography.Text>
              <PriceComparison customer={table} admin={adminTable} />
            </div>
          ) : subCategoryId && !tables.isLoading ? (
            <Typography.Paragraph type="warning">
              This agent has no customer prices of their own for this lottery: their customers pay the admin prices.
            </Typography.Paragraph>
          ) : null}
          <Row gutter={12}>
            {(
              [
                ['com1d', '1D per ticket'],
                ['com2d', '2D per ticket'],
                ['winCom1d', '1D per win'],
                ['winCom2d', '2D per win'],
              ] as const
            ).map(([name, label]) => (
              <Col xs={12} md={6} key={name}>
                <Form.Item name={name} label={label}>
                  <AmountInput />
                </Form.Item>
              </Col>
            ))}
          </Row>
          {!subCategoryId ? null : tables.isLoading ? (
            <Skeleton active />
          ) : !table ? (
            <Typography.Text type="warning">
              This agent has no price table for this lottery, so only 1D / 2D rules apply.
            </Typography.Text>
          ) : (
            <>
              {table.tiers3d.map((t) => (
                <Row gutter={8} key={`3-${t.id}`} align="bottom">
                  <Col span={24}>
                    <Typography.Text strong>3D · {t.typeName}</Typography.Text>
                  </Col>
                  <Col xs={12} md={6}>
                    <Form.Item name={`t3_${t.id}_ticket`} label="Per ticket">
                      <AmountInput placeholder="none" />
                    </Form.Item>
                  </Col>
                  {(
                    [
                      ['abc', 'Win ABC'],
                      ['bc', 'Win BC'],
                      ['c', 'Win C'],
                    ] as const
                  ).map(([k, label]) => (
                    <Col xs={12} md={6} key={k}>
                      <Form.Item name={`t3_${t.id}_${k}`} label={label} rules={winRule}>
                        <InputNumber min={0} precision={0} prefix="₹" style={{ width: '100%' }} />
                      </Form.Item>
                    </Col>
                  ))}
                </Row>
              ))}
              {table.tiers4d.map((t) => (
                <Row gutter={8} key={`4-${t.id}`} align="bottom">
                  <Col span={24}>
                    <Typography.Text strong>4D · {t.typeName}</Typography.Text>
                  </Col>
                  <Col xs={12} md={4}>
                    <Form.Item name={`t4_${t.id}_ticket`} label="Per ticket">
                      <AmountInput placeholder="none" />
                    </Form.Item>
                  </Col>
                  {(
                    [
                      ['abcd', 'Win ABCD'],
                      ['bcd', 'BCD'],
                      ['cd', 'CD'],
                      ['d', 'D'],
                    ] as const
                  ).map(([k, label]) => (
                    <Col xs={12} md={5} key={k}>
                      <Form.Item name={`t4_${t.id}_${k}`} label={label} rules={winRule}>
                        <InputNumber min={0} precision={0} prefix="₹" style={{ width: '100%' }} />
                      </Form.Item>
                    </Col>
                  ))}
                </Row>
              ))}
            </>
          )}
        </>
      )}
    </FormModal>
  );
}

/** An agent's commission rules. `own`: the signed-in agent reads their own (set by the admin, read-only). */
export function CommissionsTab({ agent, own = false }: { agent: Pick<Agent, 'id'>; own?: boolean }) {
  const { identity } = useAuth();
  const manage = !own && can(identity, ['agents.manage']);
  const rules = useApi<Commissions>(own ? '/agent/commissions' : `/admin/agents/${agent.id}/commissions`);
  const digitBrands = useBrands('digits');
  const kuberaBrands = useBrands('kubera');
  const name = new Map(
    [...(digitBrands.data?.data ?? []), ...(kuberaBrands.data?.data ?? [])].map((b) => [b.id, b.name]),
  );
  const confirm = useConfirm();
  const [editingDigit, setEditingDigit] = useState<{ subCategoryId: number | null; rule: DigitRule | null } | null>(
    null,
  );
  const [editingKubera, setEditingKubera] = useState<{
    subCategoryId?: number;
    ticketCommission?: string;
    winCommission?: string;
  } | null>(null);
  const refresh = [`/admin/agents/${agent.id}`];
  const removeDigit = useApiMutation((sub: number) => del(`/admin/agents/${agent.id}/commissions/digits/${sub}`), {
    refresh,
    quiet: true,
  });
  const removeKubera = useApiMutation((sub: number) => del(`/admin/agents/${agent.id}/commissions/kubera/${sub}`), {
    refresh,
    quiet: true,
  });
  const saveKubera = useApiMutation(
    (v: { subCategoryId: number; ticketCommission: string; winCommission: string }) =>
      api(`/admin/agents/${agent.id}/commissions/kubera/${v.subCategoryId}`, {
        method: 'PUT',
        body: { ticketCommission: v.ticketCommission, winCommission: v.winCommission },
      }),
    { refresh, done: 'Kubera commission saved', quiet: true },
  );
  const data = rules.data?.data;
  if (rules.error) return <ErrorAlert error={rules.error} />;
  if (!data) return <Skeleton active />;

  return (
    <Space orientation="vertical" size={20} style={{ width: '100%' }}>
      <Card
        size="small"
        title="Digit games"
        extra={
          manage ? (
            <Button
              size="small"
              icon={<PlusOutlined />}
              onClick={() => setEditingDigit({ subCategoryId: null, rule: null })}
            >
              Add lottery
            </Button>
          ) : null
        }
      >
        {data.digits.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No digit commission rules" />
        ) : (
          data.digits.map((r) => (
            <div key={r.subCategoryId} className="subsection" style={{ marginTop: 0, paddingTop: 12 }}>
              <Space style={{ width: '100%', justifyContent: 'space-between' }}>
                <b>{name.get(r.subCategoryId) ?? `Lottery #${r.subCategoryId}`}</b>
                {manage ? (
                  <Space>
                    <Button
                      size="small"
                      icon={<EditOutlined />}
                      onClick={() => setEditingDigit({ subCategoryId: r.subCategoryId, rule: r })}
                    >
                      Edit
                    </Button>
                    <Tooltip title={'Remove rules'}>
                      <Button
                        size="small"
                        danger
                        type="text"
                        icon={<DeleteOutlined />}
                        aria-label="Remove rules"
                        onClick={() =>
                          confirm({
                            title: 'Remove these commission rules?',
                            content: 'The agent earns no digit commission on this lottery from now on.',
                            okText: 'Remove',
                            danger: true,
                            done: 'Rules removed',
                            action: () => removeDigit.mutateAsync(r.subCategoryId),
                          })
                        }
                      />
                    </Tooltip>
                  </Space>
                ) : null}
              </Space>
              <Descriptions size="small" column={{ xs: 2, md: 4 }} style={{ marginTop: 8 }}>
                <Descriptions.Item label="1D ticket">{money(r.com1d)}</Descriptions.Item>
                <Descriptions.Item label="2D ticket">{money(r.com2d)}</Descriptions.Item>
                <Descriptions.Item label="1D win">{money(r.winCom1d)}</Descriptions.Item>
                <Descriptions.Item label="2D win">{money(r.winCom2d)}</Descriptions.Item>
              </Descriptions>
              {[...r.tiers3d.map((t) => ({ ...t, game: '3D' })), ...r.tiers4d.map((t) => ({ ...t, game: '4D' }))]
                .length ? (
                <Space wrap size={[6, 6]}>
                  {r.tiers3d.map((t) => (
                    <Tag key={`3${t.priceSelectionId}`}>
                      3D {t.label || 'unnamed tier'}: {money(t.ticketCom)}/ticket · win {money(t.winAbcCom)}
                    </Tag>
                  ))}
                  {r.tiers4d.map((t) => (
                    <Tag key={`4${t.priceSelectionId}`}>
                      4D {t.label || 'unnamed tier'}: {money(t.ticketCom)}/ticket · win {money(t.winAbcdCom)}
                    </Tag>
                  ))}
                </Space>
              ) : null}
            </div>
          ))
        )}
      </Card>
      <Card
        size="small"
        title="Kubera"
        extra={
          manage ? (
            <Button size="small" icon={<PlusOutlined />} onClick={() => setEditingKubera({})}>
              Add lottery
            </Button>
          ) : null
        }
      >
        <Table
          size="small"
          rowKey="id"
          pagination={false}
          dataSource={data.kubera}
          locale={{ emptyText: 'No Kubera commission rules' }}
          columns={[
            { title: 'Lottery', dataIndex: 'subCategoryId', render: (id: number) => name.get(id) ?? `#${id}` },
            { title: 'Per ticket', dataIndex: 'ticketCommission', align: 'right', render: money },
            { title: 'Per win', dataIndex: 'winCommission', align: 'right', render: money },
            ...(manage
              ? [
                  {
                    title: '',
                    className: 'nowrap',
                    align: 'right' as const,
                    render: (_: unknown, k: Commissions['kubera'][number]) => (
                      <Space>
                        <Tooltip title={'Edit'}>
                          <Button
                            size="small"
                            type="text"
                            icon={<EditOutlined />}
                            aria-label="Edit"
                            onClick={() => setEditingKubera(k)}
                          />
                        </Tooltip>
                        <Tooltip title={'Remove'}>
                          <Button
                            size="small"
                            type="text"
                            danger
                            icon={<DeleteOutlined />}
                            aria-label="Remove"
                            onClick={() =>
                              confirm({
                                title: 'Remove this Kubera commission?',
                                content: 'The agent earns no Kubera commission on this lottery from now on.',
                                okText: 'Remove',
                                danger: true,
                                done: 'Rule removed',
                                action: () => removeKubera.mutateAsync(k.subCategoryId),
                              })
                            }
                          />
                        </Tooltip>
                      </Space>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </Card>
      {editingDigit ? (
        <DigitRuleModal
          agentId={agent.id}
          subCategoryId={editingDigit.subCategoryId}
          rule={editingDigit.rule}
          onClose={() => setEditingDigit(null)}
        />
      ) : null}
      <FormModal<{ subCategoryId: number; ticketCommission: string; winCommission: string }>
        open={editingKubera !== null}
        title="Kubera commission"
        initialValues={editingKubera ?? undefined}
        onClose={() => setEditingKubera(null)}
        onSubmit={(v) =>
          saveKubera.mutateAsync({ ...v, subCategoryId: editingKubera?.subCategoryId ?? v.subCategoryId })
        }
      >
        {() => (
          <>
            <Form.Item name="subCategoryId" label="Lottery" rules={[{ required: !editingKubera?.subCategoryId }]}>
              <Select
                disabled={Boolean(editingKubera?.subCategoryId)}
                options={(kuberaBrands.data?.data ?? []).map((b) => ({ value: b.id, label: b.name }))}
              />
            </Form.Item>
            <Form.Item name="ticketCommission" label="Per ticket" rules={[{ required: true }]}>
              <AmountInput />
            </Form.Item>
            <Form.Item name="winCommission" label="Per win" rules={[{ required: true }]}>
              <AmountInput />
            </Form.Item>
          </>
        )}
      </FormModal>
    </Space>
  );
}

function AgentDrawer({ agent, onClose }: { agent: Agent | null; onClose: () => void }) {
  const { identity } = useAuth();
  const manage = can(identity, ['agents.manage']);
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const [password, setPassword] = useState(false);
  const refresh = ['/admin/agents', '/admin/users'];
  const save = useApiMutation((body: Record<string, unknown>) => patch(`/admin/agents/${agent?.id}`, body), {
    refresh,
    done: 'Agent saved',
    quiet: true,
  });
  const remove = useApiMutation(() => del(`/admin/agents/${agent?.id}`), { refresh, quiet: true });
  const fresh = useApi<Agent>(agent ? `/admin/agents/${agent.id}` : null);
  const a = fresh.data?.data ?? agent;

  return (
    <Drawer
      open={agent !== null}
      onClose={onClose}
      size="large"
      destroyOnHidden
      title={a ? `${a.name} · @${a.username}` : ''}
      extra={
        a && manage ? (
          <Space>
            <Button icon={<EditOutlined />} onClick={() => setEditing(true)}>
              Edit
            </Button>
            <Button icon={<KeyOutlined />} onClick={() => setPassword(true)}>
              New password
            </Button>
            <Tooltip title={'Delete agent'}>
              <Button
                danger
                icon={<DeleteOutlined />}
                aria-label="Delete agent"
                onClick={() =>
                  confirm({
                    title: `Delete ${a.name}?`,
                    content:
                      'Refused while commission is still owed. The agent’s customers move to “no agent” (admin prices).',
                    okText: 'Delete',
                    danger: true,
                    done: 'Agent deleted',
                    action: async () => {
                      const r = await remove.mutateAsync(undefined);
                      onClose();
                      return r;
                    },
                  })
                }
              />
            </Tooltip>
          </Space>
        ) : null
      }
    >
      {!a ? null : (
        <Tabs
          items={[
            {
              key: 'profile',
              label: 'Profile',
              children: (
                <Space orientation="vertical" size={20} style={{ width: '100%' }}>
                  <div className="result-stats">
                    <div>
                      <span>Customers</span>
                      <b>{count(a.customers)}</b>
                    </div>
                    <div>
                      <span>Total sales</span>
                      <b>{money(a.totalSales)}</b>
                    </div>
                    <div>
                      <span>Commission owed</span>
                      <b>{money(a.commissionBalance)}</b>
                    </div>
                  </div>
                  <Descriptions bordered size="small" column={1}>
                    <Descriptions.Item label="Status">
                      <Tag color={a.status === 'active' ? 'success' : 'default'}>
                        {a.status === 'active' ? 'Active' : 'Inactive'}
                      </Tag>
                    </Descriptions.Item>
                    <Descriptions.Item label="Referral code">
                      <Typography.Text copyable className="mono-number">
                        {a.referralCode}
                      </Typography.Text>
                    </Descriptions.Item>
                    <Descriptions.Item label="Phone">{a.phone}</Descriptions.Item>
                    <Descriptions.Item label="Email">{a.email}</Descriptions.Item>
                    <Descriptions.Item label="Since">{date(a.createdAt)}</Descriptions.Item>
                  </Descriptions>
                </Space>
              ),
            },
            {
              key: 'customers',
              label: `Customers (${a.customers})`,
              children: (
                <DataTable<Customer>
                  path={`/admin/agents/${a.id}/users`}
                  rowKey="id"
                  emptyText="No customers joined with this agent’s code yet"
                  columns={[
                    { title: 'Customer', render: (_, c) => `${c.name} #${c.id}` },
                    { title: 'Mobile', dataIndex: 'mobile' },
                    { title: 'Wallet', dataIndex: 'wallet', align: 'right', render: money },
                    { title: 'Winnings', dataIndex: 'winnings', align: 'right', render: money },
                  ]}
                />
              ),
            },
            { key: 'commission', label: 'Commission rules', children: <CommissionsTab agent={a} /> },
          ]}
        />
      )}
      <FormModal<{ name: string; email: string; active: boolean }>
        open={editing}
        title="Edit agent"
        initialValues={a ? { name: a.name, email: a.email, active: a.status === 'active' } : undefined}
        onClose={() => setEditing(false)}
        onSubmit={(v) => save.mutateAsync({ name: v.name, email: v.email, status: v.active ? 'active' : 'inactive' })}
      >
        {() => (
          <>
            <Form.Item name="name" label="Name" rules={[{ required: true, min: 2, max: 100 }]}>
              <Input />
            </Form.Item>
            <Form.Item name="email" label="Email" rules={[{ required: true, type: 'email' }]}>
              <Input />
            </Form.Item>
            <Form.Item
              name="active"
              label="Active"
              valuePropName="checked"
              extra="An inactive agent cannot sign in; signing out happens at once."
            >
              <Switch />
            </Form.Item>
          </>
        )}
      </FormModal>
      <FormModal<{ password: string }>
        open={password}
        title="New password for the agent"
        okText="Set password"
        onClose={() => setPassword(false)}
        onSubmit={(v) => save.mutateAsync({ password: v.password })}
      >
        {() => (
          <Form.Item
            name="password"
            label="New password"
            rules={[{ required: true, min: 6, max: 72 }]}
            extra="The agent is signed out everywhere."
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
        )}
      </FormModal>
    </Drawer>
  );
}

/** Agents (PHP Agent Management → Agent List). */
export function AgentsPage() {
  const { identity } = useAuth();
  const manage = can(identity, ['agents.manage']);
  const agents = useApi<Agent[]>('/admin/agents');
  const [open, setOpen] = useState<Agent | null>(null);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState('');
  const create = useApiMutation((body: Record<string, unknown>) => post('/admin/agents', body), {
    refresh: ['/admin/agents'],
    done: 'Agent created — the admin prices were copied for the agent',
    quiet: true,
  });
  const rows = (agents.data?.data ?? []).filter((a) =>
    `${a.name} ${a.username} ${a.phone} ${a.referralCode}`.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <>
      <PageHeader
        description="Agents bring customers with their referral code and earn commission on their customers’ tickets. A new agent starts with a copy of the admin prices."
        actions={
          manage ? (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
              New agent
            </Button>
          ) : null
        }
      />
      <Card className="panel-card" variant="borderless">
        <Input.Search
          allowClear
          placeholder="Name, username, phone or code"
          onChange={(e) => setSearch(e.target.value)}
          style={{ width: 300, marginBottom: 16 }}
        />
        <Table<Agent>
          rowKey="id"
          loading={agents.isLoading}
          dataSource={rows}
          pagination={clientPaging}
          onRow={(a) => ({ onClick: () => setOpen(a), style: { cursor: 'pointer' } })}
          columns={[
            {
              title: 'Agent',
              render: (_, a) => (
                <span>
                  <b>{a.name}</b> <span className="muted">@{a.username}</span>
                </span>
              ),
            },
            {
              title: 'Code',
              dataIndex: 'referralCode',
              render: (c: string) => (
                <span className="mono-number" style={{ fontWeight: 500 }}>
                  {c}
                </span>
              ),
            },
            { title: 'Phone', dataIndex: 'phone' },
            {
              title: 'Status',
              dataIndex: 'status',
              render: (s: string) => (
                <Tag color={s === 'active' ? 'success' : 'default'}>{s === 'active' ? 'Active' : 'Inactive'}</Tag>
              ),
            },
            { title: 'Customers', dataIndex: 'customers', align: 'right', render: (n: number) => count(n) },
            { title: 'Sales', dataIndex: 'totalSales', align: 'right', render: money },
            {
              title: 'Owed',
              dataIndex: 'commissionBalance',
              align: 'right',
              render: (v: string) => <b className="tabular">{money(v)}</b>,
            },
          ]}
        />
      </Card>
      <AgentDrawer agent={open} onClose={() => setOpen(null)} />
      <FormModal<{
        name: string;
        phone: string;
        email: string;
        username: string;
        password: string;
        referralCode?: string;
      }>
        open={creating}
        title="New agent"
        okText="Create agent"
        onClose={() => setCreating(false)}
        onSubmit={(v) => create.mutateAsync({ ...v, referralCode: v.referralCode || undefined })}
      >
        {() => (
          <>
            <Form.Item name="name" label="Name" rules={[{ required: true, min: 2, max: 100 }]}>
              <Input />
            </Form.Item>
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item
                  name="phone"
                  label="Phone"
                  rules={[{ required: true }, { pattern: /^\d{6,15}$/, message: 'Digits only' }]}
                >
                  <Input />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item name="email" label="Email" rules={[{ required: true, type: 'email' }]}>
                  <Input />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item name="username" label="Username" rules={[{ required: true, min: 3, max: 100 }]}>
                  <Input autoComplete="off" />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item name="password" label="Password" rules={[{ required: true, min: 6, max: 72 }]}>
                  <Input.Password autoComplete="new-password" />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item
              name="referralCode"
              label="Referral code"
              extra="Leave empty to generate one."
              rules={[{ pattern: /^[A-Za-z0-9]{3,20}$/, message: '3–20 letters or digits' }]}
            >
              <Input />
            </Form.Item>
          </>
        )}
      </FormModal>
    </>
  );
}
