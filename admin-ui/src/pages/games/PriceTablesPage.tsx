import { DeleteOutlined, EditOutlined, MinusCircleOutlined, PlusOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Drawer,
  Empty,
  Form,
  InputNumber,
  Row,
  Select,
  Skeleton,
  Space,
  Tag,
  Typography,
  Tooltip,
} from 'antd';
import { Table } from '../../components/ExcelTable';
import { useMemo, useState } from 'react';
import { del, post, put, useApi, useApiMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { PageHeader, useBrands } from '../../components/common';
import { ErrorAlert } from '../../components/ErrorAlert';
import { FitToTargetButton, MinimumPriceButton, PaybackBadge, usePaybackInfo } from '../../components/Payback';
import { useConfirm } from '../../components/useConfirm';
import { applyFieldErrors } from '../../lib/errors';
import { money } from '../../lib/format';
import type { GameType } from './GameTypesPage';

interface Tier3 {
  id?: number;
  typeId: number;
  typeName?: string;
  ticketPrice: string;
  winAbc: string;
  winBc: string;
  winC: string;
}
interface Tier4 {
  id?: number;
  typeId: number;
  typeName?: string;
  ticketPrice: string;
  winAbcd: string;
  winBcd: string;
  winCd: string;
  winD: string;
}
export interface PriceTable {
  id: number;
  subCategoryId: number;
  subCategoryName: string;
  agentId: number;
  price1d: string;
  win1d: string;
  price2d: string;
  win2d: string;
  tiers3d: Tier3[];
  tiers4d: Tier4[];
}

/** ₹ amount input (decimal string, never a float). */
export function AmountInput(props: { value?: string; onChange?: (v: string | null) => void; placeholder?: string }) {
  return (
    <InputNumber<string>
      stringMode
      min="0"
      step="1"
      precision={2}
      prefix="₹"
      style={{ width: '100%' }}
      value={props.value}
      placeholder={props.placeholder}
      onChange={(v) => props.onChange?.(v)}
    />
  );
}

const amountRule = [{ required: true, message: 'Required' }];

/** Live payback of one 3D / 4D tier in the editor, with "Fit to 70%" when above the limit. */
function TierPayback<K extends string>(props: {
  game: '3D' | '4D';
  tier: (Partial<Record<K, string>> & { ticketPrice?: string }) | undefined;
  keys: K[];
  target: number;
  onApply: (key: K, prize: string) => void;
}) {
  const prizes = props.keys.map((k) => props.tier?.[k]);
  return (
    <Col xs={24} style={{ marginTop: -12, marginBottom: 12 }}>
      <span className="flex items-center gap-2">
        <span className="muted text-xs">Payback</span>
        <PaybackBadge game={props.game} price={props.tier?.ticketPrice} prizes={prizes} target={props.target} />
        <FitToTargetButton
          game={props.game}
          price={props.tier?.ticketPrice}
          prizes={prizes}
          target={props.target}
          onApply={(next) => props.keys.forEach((k, i) => props.onApply(k, next[i]!))}
        />
      </span>
    </Col>
  );
}

function TierTable3({ tiers, target }: { tiers: Tier3[]; target: number }) {
  return (
    <Table<Tier3>
      size="small"
      rowKey={(t) => String(t.id ?? t.typeId)}
      pagination={false}
      scroll={{ x: 'max-content' }}
      dataSource={tiers}
      locale={{ emptyText: 'No 3D tiers' }}
      columns={[
        { title: '3D tier', dataIndex: 'typeName' },
        { title: 'Ticket', dataIndex: 'ticketPrice', align: 'right', render: money },
        { title: 'Wins ABC', dataIndex: 'winAbc', align: 'right', render: money },
        { title: 'BC', dataIndex: 'winBc', align: 'right', render: money },
        { title: 'C', dataIndex: 'winC', align: 'right', render: money },
        {
          title: 'Payback',
          render: (_, t) => (
            <PaybackBadge
              game="3D"
              price={t.ticketPrice}
              prizes={[t.winAbc, t.winBc, t.winC]}
              target={target}
              compact
            />
          ),
        },
      ]}
    />
  );
}

function TierTable4({ tiers, target }: { tiers: Tier4[]; target: number }) {
  return (
    <Table<Tier4>
      size="small"
      rowKey={(t) => String(t.id ?? t.typeId)}
      pagination={false}
      scroll={{ x: 'max-content' }}
      dataSource={tiers}
      locale={{ emptyText: 'No 4D tiers' }}
      columns={[
        { title: '4D tier', dataIndex: 'typeName' },
        { title: 'Ticket', dataIndex: 'ticketPrice', align: 'right', render: money },
        { title: 'Wins ABCD', dataIndex: 'winAbcd', align: 'right', render: money },
        { title: 'BCD', dataIndex: 'winBcd', align: 'right', render: money },
        { title: 'CD', dataIndex: 'winCd', align: 'right', render: money },
        { title: 'D', dataIndex: 'winD', align: 'right', render: money },
        {
          title: 'Payback',
          render: (_, t) => (
            <PaybackBadge
              game="4D"
              price={t.ticketPrice}
              prizes={[t.winAbcd, t.winBcd, t.winCd, t.winD]}
              target={target}
              compact
            />
          ),
        },
      ]}
    />
  );
}

type Editing = { mode: 'new' } | { mode: 'edit'; table: PriceTable };

/** Tier names match across tables by name (as the server does): "4D  Diamond" = "4d diamond". */
const tierKey = (name?: string) => (name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

interface PriceRow {
  key: string;
  game: string;
  customer: string;
  admin: string | null;
}

function priceRows(customer: PriceTable, admin: PriceTable | undefined): PriceRow[] {
  const admin3 = new Map((admin?.tiers3d ?? []).map((t) => [tierKey(t.typeName), t.ticketPrice]));
  const admin4 = new Map((admin?.tiers4d ?? []).map((t) => [tierKey(t.typeName), t.ticketPrice]));
  return [
    { key: '1d', game: '1D', customer: customer.price1d, admin: admin?.price1d ?? null },
    { key: '2d', game: '2D', customer: customer.price2d, admin: admin?.price2d ?? null },
    ...customer.tiers3d.map((t) => ({
      key: `3d-${t.id ?? t.typeId}`,
      game: t.typeName ?? '3D',
      customer: t.ticketPrice,
      admin: admin3.get(tierKey(t.typeName)) ?? null,
    })),
    ...customer.tiers4d.map((t) => ({
      key: `4d-${t.id ?? t.typeId}`,
      game: t.typeName ?? '4D',
      customer: t.ticketPrice,
      admin: admin4.get(tierKey(t.typeName)) ?? null,
    })),
  ];
}

/**
 * Owner 2026-12-14: an agent's price table holds the CUSTOMER price (what the agent's
 * customers pay); the admin default table holds the ADMIN price. Shown side by side with
 * the agent's margin per ticket (customer price − admin price), which the agent earns on
 * top of the commission rate.
 */
export function PriceComparison({ customer, admin }: { customer: PriceTable; admin: PriceTable | undefined }) {
  return (
    <Table<PriceRow>
      size="small"
      rowKey="key"
      pagination={false}
      scroll={{ x: 'max-content' }}
      dataSource={priceRows(customer, admin)}
      columns={[
        { title: 'Game', dataIndex: 'game' },
        {
          title: 'Customer price',
          dataIndex: 'customer',
          align: 'right',
          render: (v: string) => <b className="tabular">{money(v)}</b>,
        },
        {
          title: 'Admin price',
          dataIndex: 'admin',
          align: 'right',
          render: (v: string | null) =>
            v === null ? (
              <span className="muted">not in admin prices</span>
            ) : (
              <span className="tabular">{money(v)}</span>
            ),
        },
        {
          title: 'Agent margin per ticket',
          align: 'right',
          render: (_, r) => {
            if (r.admin === null) return <span className="muted">—</span>;
            const margin = Number(r.customer) - Number(r.admin);
            return (
              <span className="tabular" style={margin < 0 ? { color: '#dc2626' } : undefined}>
                {money(margin.toFixed(2))}
              </span>
            );
          },
        },
      ]}
    />
  );
}

/**
 * Ticket prices and prizes per brand (PHP "Add New Ticket & Amount"). Admin defaults or one agent's own prices.
 * `agent`: the signed-in agent's own tables (PHP Agent → Lottery Games) — edit amounts only; the admin
 * creates the tables and their tiers.
 */
export function PriceTablesPage({ agent = false }: { agent?: boolean }) {
  const { identity } = useAuth();
  const [owner, setOwner] = useState(0);
  const [editing, setEditing] = useState<Editing | null>(null);
  const { targets, adminPrizes } = usePaybackInfo();
  const base = agent ? '/agent/price-tables' : '/admin/price-tables';
  const tables = useApi<PriceTable[]>(base, agent ? undefined : { agentId: owner });
  // owner 2026-12-14: with an agent chosen, the admin prices are shown next to the agent's customer prices
  const adminTables = useApi<PriceTable[]>(!agent && owner ? base : null, { agentId: 0 });
  const adminBySub = new Map((adminTables.data?.data ?? []).map((t) => [t.subCategoryId, t]));

  const agents = useApi<{ id: number; name: string }[]>(can(identity, ['agents.view']) ? '/admin/agents' : null, {
    limit: 100,
  });
  const ownerName = (agents.data?.data ?? []).find((a) => a.id === owner)?.name;
  const confirm = useConfirm();
  const remove = useApiMutation((id: number) => del(`/admin/price-tables/${id}`), {
    refresh: ['/admin/price-tables'],
    quiet: true,
  });

  const ownerOptions = [
    { value: 0, label: 'Admin prices (customers without an agent)' },
    ...(agents.data?.data ?? []).map((a) => ({ value: a.id, label: `Customer prices of agent ${a.name}` })),
  ];

  return (
    <>
      <PageHeader
        description={
          agent
            ? 'What a ticket costs my customers and what it wins. New lotteries and 3D / 4D tiers are added by the admin.'
            : 'What a ticket costs and what it wins. Admin prices apply to customers without an agent and are the base of every agent; an agent can have their own customer prices, and the difference is the agent’s margin.'
        }
        actions={
          agent ? undefined : (
            <Space wrap>
              <Select value={owner} onChange={setOwner} options={ownerOptions} style={{ width: 300 }} />
              <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing({ mode: 'new' })}>
                New price table
              </Button>
            </Space>
          )
        }
      />
      {tables.error ? <ErrorAlert error={tables.error} /> : null}
      {!agent && owner ? (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title={`Customer prices of agent ${ownerName ?? `#${owner}`}`}
          description="These are the prices this agent’s customers pay and the prizes they win. Each table shows the admin price next to it: the difference is the agent’s margin per ticket, earned on top of the commission rate set under Agents → Commission."
        />
      ) : null}
      {tables.isLoading ? (
        <Card className="panel-card" variant="borderless">
          <Skeleton active />
        </Card>
      ) : (tables.data?.data ?? []).length === 0 ? (
        <Card className="panel-card" variant="borderless">
          <Empty
            description={
              agent ? 'No prices of your own yet — ask the admin to set them up' : 'No price tables for this owner yet'
            }
          />
        </Card>
      ) : (
        <div className="dash-grid">
          {(tables.data?.data ?? []).map((t) => (
            <Card
              key={t.id}
              className="panel-card"
              variant="borderless"
              title={
                <Space>
                  {t.subCategoryName}
                  {agent ? (
                    <Tag color="blue">My customers’ prices</Tag>
                  ) : t.agentId ? (
                    <Tag color="blue">Customer prices · agent {ownerName ?? `#${t.agentId}`}</Tag>
                  ) : (
                    <Tag color="purple">Admin prices</Tag>
                  )}
                </Space>
              }
              extra={
                <Space>
                  <Button icon={<EditOutlined />} onClick={() => setEditing({ mode: 'edit', table: t })}>
                    Edit
                  </Button>
                  {agent ? null : (
                    <Tooltip title={'Delete price table'}>
                      <Button
                        danger
                        type="text"
                        icon={<DeleteOutlined />}
                        aria-label="Delete price table"
                        onClick={() =>
                          confirm({
                            title: `Delete the ${t.subCategoryName} price table?`,
                            content: 'Customers of this owner can no longer buy this lottery until a new table exists.',
                            okText: 'Delete',
                            danger: true,
                            done: 'Price table deleted',
                            action: () => remove.mutateAsync(t.id),
                          })
                        }
                      />
                    </Tooltip>
                  )}
                </Space>
              }
            >
              <Descriptions size="small" column={{ xs: 2, sm: 4 }} style={{ marginBottom: 12 }}>
                <Descriptions.Item label={t.agentId ? '1D customer price' : '1D ticket'}>
                  {money(t.price1d)}
                </Descriptions.Item>
                <Descriptions.Item label="1D wins">{money(t.win1d)}</Descriptions.Item>
                <Descriptions.Item label={t.agentId ? '2D customer price' : '2D ticket'}>
                  {money(t.price2d)}
                </Descriptions.Item>
                <Descriptions.Item label="2D wins">{money(t.win2d)}</Descriptions.Item>
                <Descriptions.Item label="1D payback">
                  <PaybackBadge
                    game="1D"
                    price={t.price1d}
                    prizes={[agent ? (adminPrizes?.digits[String(t.subCategoryId)]?.win1d ?? t.win1d) : t.win1d]}
                    target={targets['1D']}
                    compact
                  />
                </Descriptions.Item>
                <Descriptions.Item label="2D payback">
                  <PaybackBadge
                    game="2D"
                    price={t.price2d}
                    prizes={[agent ? (adminPrizes?.digits[String(t.subCategoryId)]?.win2d ?? t.win2d) : t.win2d]}
                    target={targets['2D']}
                    compact
                  />
                </Descriptions.Item>
              </Descriptions>
              {!agent && t.agentId ? (
                <div style={{ marginBottom: 16 }}>
                  <Typography.Text strong>Customer price and admin price</Typography.Text>
                  {adminTables.isLoading ? (
                    <Skeleton active paragraph={{ rows: 2 }} title={false} />
                  ) : (
                    <PriceComparison customer={t} admin={adminBySub.get(t.subCategoryId)} />
                  )}
                </div>
              ) : null}
              <Row gutter={[16, 16]}>
                <Col xs={24} xxl={10}>
                  <TierTable3 tiers={t.tiers3d} target={targets['3D']} />
                </Col>
                <Col xs={24} xxl={14}>
                  <TierTable4 tiers={t.tiers4d} target={targets['4D']} />
                </Col>
              </Row>
            </Card>
          ))}
        </div>
      )}
      <PriceTableDrawer
        editing={editing}
        agent={agent}
        owner={owner}
        tables={tables.data?.data ?? []}
        onEdit={(table) => setEditing({ mode: 'edit', table })}
        onClose={() => setEditing(null)}
      />
    </>
  );
}

interface FormValues {
  subCategoryId?: number;
  price1d: string;
  win1d: string;
  price2d: string;
  win2d: string;
  tiers3d: Tier3[];
  tiers4d: Tier4[];
}

function PriceTableDrawer(props: {
  editing: Editing | null;
  /** the agent's own table: amounts only, tiers fixed (agents cannot read the game types) */
  agent: boolean;
  owner: number;
  /** this owner's tables: a brand that already has one opens it to edit (one table per brand and owner) */
  tables: PriceTable[];
  onEdit: (table: PriceTable) => void;
  onClose: () => void;
}) {
  const [form] = Form.useForm<FormValues>();
  const brand = Form.useWatch('subCategoryId', form);
  const values = Form.useWatch([], form) as FormValues | undefined;
  const { targets, adminPrizes } = usePaybackInfo();
  const subCategoryId = props.editing?.mode === 'edit' ? props.editing.table.subCategoryId : brand;
  const types = useApi<GameType[]>(subCategoryId && !props.agent ? '/admin/game-types' : null, { subCategoryId });
  const brands = useBrands('digits');
  const base = props.agent ? '/agent/price-tables' : '/admin/price-tables';
  // owner 2026-12-14: the editor opens on the SAVED table (read again from the server), not on the
  // list's copy, so tiers added in the last save always show
  const editId = props.editing?.mode === 'edit' ? props.editing.table.id : null;
  const saved = useApi<PriceTable>(editId ? `${base}/${editId}` : null, undefined, { staleTime: 0 });
  const table = props.editing?.mode === 'edit' ? (saved.data?.data ?? null) : null;
  const save = useApiMutation(
    (v: FormValues) =>
      props.editing?.mode === 'edit'
        ? put(`${base}/${props.editing.table.id}`, v)
        : post('/admin/price-tables', { ...v, agentId: props.owner }),
    { refresh: [base, '/agent/dashboard'], done: 'Prices saved', quiet: true },
  );
  const fixed = props.agent;
  /** tier names of the table being edited — shown instead of the type picker for agents */
  const tierOptions = (game: '3D' | '4D') => {
    if (!fixed) return typeOptions(game);
    const tiers: { typeId: number; typeName?: string }[] = (game === '3D' ? table?.tiers3d : table?.tiers4d) ?? [];
    return tiers.map((t) => ({ value: t.typeId, label: t.typeName || 'unnamed tier' }));
  };
  const [error, setError] = useState<unknown>(null);

  const initial = useMemo<FormValues | undefined>(() => {
    if (!props.editing) return undefined;
    if (props.editing.mode === 'new')
      return { price1d: '', win1d: '', price2d: '', win2d: '', tiers3d: [], tiers4d: [] };
    const t = table;
    if (!t) return undefined;
    return {
      price1d: t.price1d,
      win1d: t.win1d,
      price2d: t.price2d,
      win2d: t.win2d,
      tiers3d: t.tiers3d,
      tiers4d: t.tiers4d,
    };
  }, [props.editing, table]);

  const typeOptions = (game: '3D' | '4D') =>
    (types.data?.data ?? []).filter((t) => t.gameType === game).map((t) => ({ value: t.id, label: t.name }));

  const submit = async () => {
    const values = await form.validateFields();
    setError(null);
    try {
      await save.mutateAsync(values);
      props.onClose();
    } catch (e) {
      if (!applyFieldErrors(form, e)) setError(e);
    }
  };

  // owner 2026-12-14: every brand is listed; one that already has prices for this owner opens them
  const tableOf = (brandId: number) => props.tables.find((t) => t.subCategoryId === brandId);
  const brandOptions = (brands.data?.data ?? []).map((b) => ({
    value: b.id,
    label: tableOf(b.id) ? `${b.name} (has prices: opens them to edit)` : b.name,
  }));

  return (
    <Drawer
      open={props.editing !== null}
      onClose={props.onClose}
      size="large"
      destroyOnHidden
      title={props.editing?.mode === 'edit' ? `${props.editing.table.subCategoryName} prices` : 'New price table'}
      extra={
        <Space>
          <Button onClick={props.onClose}>Cancel</Button>
          <Button
            type="primary"
            loading={save.isPending}
            disabled={props.editing?.mode === 'edit' && !table}
            onClick={submit}
          >
            Save prices
          </Button>
        </Space>
      }
    >
      {error ? <ErrorAlert error={error} /> : null}
      {saved.error ? <ErrorAlert error={saved.error} /> : null}
      {props.editing?.mode === 'edit' && !table && !saved.error ? <Skeleton active /> : null}
      <Form
        hidden={props.editing?.mode === 'edit' && !table}
        form={form}
        layout="vertical"
        requiredMark={false}
        initialValues={initial}
        key={JSON.stringify(initial)}
      >
        {props.editing?.mode === 'new' ? (
          <Form.Item name="subCategoryId" label="Brand" rules={[{ required: true, message: 'Choose a brand' }]}>
            <Select
              placeholder="Choose a brand"
              showSearch={{ optionFilterProp: 'label' }}
              options={brandOptions}
              onChange={(id: number) => {
                const existing = tableOf(id);
                if (existing) props.onEdit(existing);
              }}
            />
          </Form.Item>
        ) : null}
        <Typography.Title level={5}>1D and 2D</Typography.Title>
        <Row gutter={12}>
          {(
            [
              ['price1d', '1D ticket'],
              ['win1d', '1D wins'],
              ['price2d', '2D ticket'],
              ['win2d', '2D wins'],
            ] as const
          ).map(([name, label]) => (
            <Col xs={12} md={6} key={name}>
              <Form.Item name={name} label={label} rules={amountRule}>
                <AmountInput />
              </Form.Item>
            </Col>
          ))}
        </Row>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2" style={{ marginTop: -8, marginBottom: 20 }}>
          {(['1D', '2D'] as const).map((game) => {
            const price = game === '1D' ? values?.price1d : values?.price2d;
            // an agent's customers are paid the ADMIN 1D / 2D prize: only the agent's price changes the payback
            const paid = props.agent ? adminPrizes?.digits[String(subCategoryId)] : undefined;
            const win = paid
              ? game === '1D'
                ? paid.win1d
                : paid.win2d
              : game === '1D'
                ? values?.win1d
                : values?.win2d;
            return (
              <span key={game} className="flex items-center gap-2">
                <b>{game}</b>
                <PaybackBadge game={game} price={price} prizes={[win]} target={targets[game]} />
                {paid ? (
                  <MinimumPriceButton
                    game={game}
                    price={price}
                    prizes={[win]}
                    target={targets[game]}
                    onApply={(p) => form.setFieldValue(game === '1D' ? 'price1d' : 'price2d', p)}
                  />
                ) : (
                  <FitToTargetButton
                    game={game}
                    price={price}
                    prizes={[win]}
                    target={targets[game]}
                    onApply={([p]) => form.setFieldValue(game === '1D' ? 'win1d' : 'win2d', p)}
                  />
                )}
              </span>
            );
          })}
        </div>
        {props.agent && adminPrizes?.digits[String(subCategoryId)] ? (
          <Alert
            type="info"
            showIcon
            style={{ marginTop: -8, marginBottom: 20 }}
            title={`1D and 2D winners are paid the admin prizes (1D ₹${adminPrizes.digits[String(subCategoryId)]!.win1d}, 2D ₹${adminPrizes.digits[String(subCategoryId)]!.win2d}), not the "wins" amounts above — your price sets the payback.`}
          />
        ) : null}

        {!subCategoryId ? (
          <Alert type="info" showIcon title="Choose the brand to add its 3D and 4D tiers." />
        ) : (
          <>
            <Typography.Title level={5}>3D tiers</Typography.Title>
            <Form.List name="tiers3d">
              {(fields, { add, remove }) => (
                <>
                  {fields.map((field) => (
                    <Row gutter={8} key={field.key} align="bottom">
                      <Form.Item name={[field.name, 'id']} hidden>
                        <InputNumber />
                      </Form.Item>
                      <Col xs={24} md={6}>
                        <Form.Item
                          name={[field.name, 'typeId']}
                          label="Tier"
                          rules={[{ required: true, message: 'Choose' }]}
                        >
                          <Select options={tierOptions('3D')} placeholder="3D type" disabled={fixed} />
                        </Form.Item>
                      </Col>
                      {(
                        [
                          ['ticketPrice', 'Ticket'],
                          ['winAbc', 'Wins ABC'],
                          ['winBc', 'BC'],
                          ['winC', 'C'],
                        ] as const
                      ).map(([name, label]) => (
                        <Col xs={12} md={4} key={name}>
                          <Form.Item
                            name={[field.name, name]}
                            label={label}
                            rules={name === 'ticketPrice' ? amountRule : []}
                          >
                            <AmountInput />
                          </Form.Item>
                        </Col>
                      ))}
                      {fixed ? null : (
                        <Col xs={24} md={2}>
                          <Form.Item label=" ">
                            <Tooltip title={'Remove tier'}>
                              <Button
                                type="text"
                                danger
                                icon={<MinusCircleOutlined />}
                                onClick={() => remove(field.name)}
                                aria-label="Remove tier"
                              />
                            </Tooltip>
                          </Form.Item>
                        </Col>
                      )}
                      <TierPayback
                        game="3D"
                        tier={values?.tiers3d?.[field.name]}
                        keys={['winAbc', 'winBc', 'winC']}
                        target={targets['3D']}
                        onApply={(key, p) => form.setFieldValue(['tiers3d', field.name, key], p)}
                      />
                    </Row>
                  ))}
                  {fixed ? (
                    <div style={{ marginBottom: 24 }} />
                  ) : (
                    <Button
                      icon={<PlusOutlined />}
                      onClick={() => add({ ticketPrice: '', winAbc: '0', winBc: '0', winC: '0' })}
                      style={{ marginBottom: 24 }}
                    >
                      Add 3D tier
                    </Button>
                  )}
                </>
              )}
            </Form.List>

            <Typography.Title level={5}>4D tiers</Typography.Title>
            <Form.List name="tiers4d">
              {(fields, { add, remove }) => (
                <>
                  {fields.map((field) => (
                    <Row gutter={8} key={field.key} align="bottom">
                      <Form.Item name={[field.name, 'id']} hidden>
                        <InputNumber />
                      </Form.Item>
                      <Col xs={24} md={5}>
                        <Form.Item
                          name={[field.name, 'typeId']}
                          label="Tier"
                          rules={[{ required: true, message: 'Choose' }]}
                        >
                          <Select options={tierOptions('4D')} placeholder="4D type" disabled={fixed} />
                        </Form.Item>
                      </Col>
                      {(
                        [
                          ['ticketPrice', 'Ticket'],
                          ['winAbcd', 'Wins ABCD'],
                          ['winBcd', 'BCD'],
                          ['winCd', 'CD'],
                          ['winD', 'D'],
                        ] as const
                      ).map(([name, label]) => (
                        <Col xs={12} md={name === 'ticketPrice' ? 3 : 4} key={name}>
                          <Form.Item
                            name={[field.name, name]}
                            label={label}
                            rules={name === 'ticketPrice' ? amountRule : []}
                          >
                            <AmountInput />
                          </Form.Item>
                        </Col>
                      ))}
                      {fixed ? null : (
                        <Col xs={24} md={2}>
                          <Form.Item label=" ">
                            <Tooltip title={'Remove tier'}>
                              <Button
                                type="text"
                                danger
                                icon={<MinusCircleOutlined />}
                                onClick={() => remove(field.name)}
                                aria-label="Remove tier"
                              />
                            </Tooltip>
                          </Form.Item>
                        </Col>
                      )}
                      <TierPayback
                        game="4D"
                        tier={values?.tiers4d?.[field.name]}
                        keys={['winAbcd', 'winBcd', 'winCd', 'winD']}
                        target={targets['4D']}
                        onApply={(key, p) => form.setFieldValue(['tiers4d', field.name, key], p)}
                      />
                    </Row>
                  ))}
                  {fixed ? null : (
                    <Button
                      icon={<PlusOutlined />}
                      onClick={() => add({ ticketPrice: '', winAbcd: '0', winBcd: '0', winCd: '0', winD: '0' })}
                    >
                      Add 4D tier
                    </Button>
                  )}
                </>
              )}
            </Form.List>
            <Alert
              style={{ marginTop: 24 }}
              type={fixed ? 'info' : 'warning'}
              showIcon
              title={
                fixed
                  ? 'You can change the amounts. To add or remove a 3D / 4D tier, ask the admin.'
                  : 'Removing a tier that unsettled tickets still use is refused by the server.'
              }
            />
          </>
        )}
      </Form>
    </Drawer>
  );
}
