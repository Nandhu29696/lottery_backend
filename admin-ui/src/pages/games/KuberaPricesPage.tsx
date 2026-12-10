import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { Button, Card, Form, Input, Select, Space, Tooltip, type FormInstance } from 'antd';
import { Table } from '../../components/ExcelTable';
import { useState } from 'react';
import { del, patch, post, useApi, useApiMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { BrandSelect, FormModal, PageHeader, useBrands } from '../../components/common';
import { useConfirm } from '../../components/useConfirm';
import { FitToTargetButton, MinimumPriceButton, PaybackBadge, usePaybackInfo } from '../../components/Payback';
import { money } from '../../lib/format';
import { AmountInput } from './PriceTablesPage';

interface KuberaPrice {
  id: number;
  subCategoryId: number;
  agentId: number;
  ticketName: string;
  price: string;
  winAmount: string;
}

/** Live payback of the Kubera price being edited, with "Fit to 70%" when above the limit. */
function KuberaPayback<T extends { price: string; winAmount: string }>({
  form,
  target,
  adminWin,
}: {
  form: FormInstance<T>;
  target: number;
  /** agents: their customers are paid the admin prize, so only the price changes the payback */
  adminWin?: string;
}) {
  const price = Form.useWatch('price', form);
  const own = Form.useWatch('winAmount', form);
  const win = adminWin ?? own;
  return (
    <div style={{ marginTop: -8 }}>
      <div className="flex items-center gap-2">
        <span className="muted text-xs">Payback</span>
        <PaybackBadge game="KUBERA" price={price} prizes={[win]} target={target} />
        {adminWin ? (
          <MinimumPriceButton
            game="KUBERA"
            price={price}
            prizes={[win]}
            target={target}
            onApply={(p) => form.setFieldValue('price' as never, p)}
          />
        ) : (
          <FitToTargetButton
            game="KUBERA"
            price={price}
            prizes={[win]}
            target={target}
            onApply={([p]) => form.setFieldValue('winAmount' as never, p)}
          />
        )}
      </div>
      {adminWin ? (
        <p className="muted" style={{ fontSize: 12, margin: '6px 0 0' }}>
          Winners are paid the admin prize (₹{adminWin}), not the amount above — your price sets the payback.
        </p>
      ) : null}
    </div>
  );
}

/**
 * Kubera ticket price and prize per brand; admin defaults or one agent's own.
 * `agent`: the signed-in agent's own prices — edit only; the admin adds or removes them.
 */
export function KuberaPricesPage({ agent = false, embedded = false }: { agent?: boolean; embedded?: boolean }) {
  const { identity } = useAuth();
  const [owner, setOwner] = useState(0);
  const [editing, setEditing] = useState<KuberaPrice | 'new' | null>(null);
  const base = agent ? '/agent/kubera-prices' : '/admin/kubera-prices';
  const prices = useApi<KuberaPrice[]>(base, agent ? undefined : { agentId: owner });
  const brands = useBrands('kubera');
  const brandName = new Map((brands.data?.data ?? []).map((b) => [b.id, b.name]));
  const agents = useApi<{ id: number; name: string }[]>(can(identity, ['agents.view']) ? '/admin/agents' : null);
  const confirm = useConfirm();
  const { targets, adminPrizes } = usePaybackInfo();
  const paidWin = (subCategoryId?: number) =>
    agent && subCategoryId !== undefined ? adminPrizes?.kubera[String(subCategoryId)] : undefined;
  const refresh = [base];
  const save = useApiMutation(
    (v: { id?: number; subCategoryId?: number; ticketName: string; price: string; winAmount: string }) =>
      v.id
        ? patch(`${base}/${v.id}`, { ticketName: v.ticketName, price: v.price, winAmount: v.winAmount })
        : post('/admin/kubera-prices', { ...v, agentId: owner }),
    { refresh, done: 'Kubera price saved', quiet: true },
  );
  const remove = useApiMutation((id: number) => del(`/admin/kubera-prices/${id}`), { refresh, quiet: true });

  return (
    <>
      {embedded ? null : (
        <PageHeader
          description="The price of one Kubera ticket and what a winning ticket pays."
          actions={
            agent ? undefined : (
              <Space wrap>
                <Select
                  value={owner}
                  onChange={setOwner}
                  style={{ width: 300 }}
                  options={[
                    { value: 0, label: 'Admin defaults (customers without an agent)' },
                    ...(agents.data?.data ?? []).map((a) => ({ value: a.id, label: `Agent: ${a.name}` })),
                  ]}
                />
                <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing('new')}>
                  New Kubera price
                </Button>
              </Space>
            )
          }
        />
      )}
      <Card className="panel-card" variant="borderless">
        <Table<KuberaPrice>
          rowKey="id"
          loading={prices.isLoading}
          dataSource={prices.data?.data ?? []}
          pagination={false}
          locale={{
            emptyText: agent
              ? 'No Kubera prices of your own yet — ask the admin to set them up'
              : 'No Kubera prices for this owner',
          }}
          columns={[
            { title: 'Brand', dataIndex: 'subCategoryId', render: (id: number) => brandName.get(id) ?? `#${id}` },
            { title: 'Ticket', dataIndex: 'ticketName' },
            { title: 'Ticket price', dataIndex: 'price', align: 'right', render: money },
            { title: 'Winning ticket pays', dataIndex: 'winAmount', align: 'right', render: money },
            {
              title: 'Payback',
              render: (_, row) => (
                <PaybackBadge
                  game="KUBERA"
                  price={row.price}
                  prizes={[paidWin(row.subCategoryId) ?? row.winAmount]}
                  target={targets.KUBERA}
                  compact
                />
              ),
            },
            {
              title: '',
              className: 'nowrap',
              width: 110,
              align: 'right',
              render: (_, row) => (
                <Space>
                  <Tooltip title="Edit">
                    <Button
                      type="text"
                      icon={<EditOutlined />}
                      onClick={() => setEditing(row)}
                      aria-label="Edit price"
                    />
                  </Tooltip>
                  {agent ? null : (
                    <Tooltip title="Delete">
                      <Button
                        type="text"
                        danger
                        icon={<DeleteOutlined />}
                        aria-label="Delete price"
                        onClick={() =>
                          confirm({
                            title: 'Delete this Kubera price?',
                            content:
                              'Customers of this owner can no longer buy this Kubera lottery until a new price exists.',
                            okText: 'Delete',
                            danger: true,
                            done: 'Kubera price deleted',
                            action: () => remove.mutateAsync(row.id),
                          })
                        }
                      />
                    </Tooltip>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </Card>
      <FormModal<{ subCategoryId: number; ticketName: string; price: string; winAmount: string }>
        open={editing !== null}
        title={editing === 'new' ? 'New Kubera price' : 'Edit Kubera price'}
        initialValues={
          editing === 'new'
            ? { ticketName: 'A-J' }
            : editing
              ? {
                  subCategoryId: editing.subCategoryId,
                  ticketName: editing.ticketName,
                  price: editing.price,
                  winAmount: editing.winAmount,
                }
              : undefined
        }
        onClose={() => setEditing(null)}
        onSubmit={(v) => save.mutateAsync({ ...v, id: editing && editing !== 'new' ? editing.id : undefined })}
      >
        {(form) => (
          <>
            <Form.Item name="subCategoryId" label="Brand" rules={[{ required: true, message: 'Choose a brand' }]}>
              <BrandSelect kind="kubera" disabled={editing !== 'new'} />
            </Form.Item>
            <Form.Item name="ticketName" label="Ticket name" rules={[{ required: true, max: 5 }]}>
              <Input />
            </Form.Item>
            <Form.Item name="price" label="Ticket price" rules={[{ required: true }]}>
              <AmountInput />
            </Form.Item>
            <Form.Item name="winAmount" label="Winning ticket pays" rules={[{ required: true }]}>
              <AmountInput />
            </Form.Item>
            <KuberaPayback
              form={form}
              target={targets.KUBERA}
              adminWin={paidWin(editing && editing !== 'new' ? editing.subCategoryId : undefined)}
            />
          </>
        )}
      </FormModal>
    </>
  );
}
