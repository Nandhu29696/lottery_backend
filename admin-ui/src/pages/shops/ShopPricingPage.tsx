import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Form, Input, Select, Space, Tag, Tooltip } from 'antd';
import { Table } from '../../components/ExcelTable';
import { useState } from 'react';
import { del, put, useApi, useApiMutation } from '../../api/hooks';
import { FormModal, PageHeader } from '../../components/common';
import { ErrorAlert } from '../../components/ErrorAlert';
import { useConfirm } from '../../components/useConfirm';
import { money } from '../../lib/format';
import { clientPaging } from '../../components/paging';

interface Region {
  id: number;
  name: string;
}

interface Area {
  id: number;
  name: string;
}

interface Shop {
  id: number;
  shopName: string;
  uniqueName: string;
}

interface Category {
  id: number;
  name: string;
}

type GameType = '1D' | '2D' | '3D' | '4D' | 'KUBERA';

interface PriceOverride {
  id: number;
  scopeType: 'shop' | 'area' | 'region';
  scopeId: number;
  scopeName: string | null;
  /** the region of an area price */
  regionId: number | null;
  subCategoryId: number;
  subCategoryName: string | null;
  gameType: GameType;
  priceId: number;
  tierName: string | null;
  ticketPrice: string;
}

/** Owner 2026-12-14: the games and 3D / 4D tiers a price can be set for, with the default price. */
interface PriceTarget {
  gameType: GameType;
  priceId: number;
  name: string;
  defaultPrice: string | null;
}

interface PriceForm {
  scopeType: 'shop' | 'area' | 'region';
  scopeId: number;
  regionId?: number;
  kind: 'digits' | 'kubera';
  subCategoryId: number;
  /** "1D|0", "3D|12": the game and its admin tier row */
  target: string;
  ticketPrice: string;
}

const SCOPE_LABEL: Record<PriceOverride['scopeType'], string> = { region: 'Region', area: 'Area', shop: 'Shop' };
const targetKey = (gameType: string, priceId: number) => `${gameType}|${priceId}`;
const PRICE_PATTERN = /^\d{1,8}(\.\d{1,2})?$/;

/** Location-level shop prices; the most specific override takes precedence. */
export function ShopPricingPage() {
  const confirm = useConfirm();
  const [editing, setEditing] = useState<PriceOverride | 'new' | null>(null);
  const [scopeType, setScopeType] = useState<PriceForm['scopeType']>('region');
  const [regionId, setRegionId] = useState<number | undefined>();
  const [kind, setKind] = useState<PriceForm['kind']>('digits');
  const [lottery, setLottery] = useState<number | undefined>();
  const regions = useApi<Region[]>('/admin/shop-regions', undefined, { staleTime: 60_000 });
  const areas = useApi<Area[]>('/admin/shop-areas', regionId ? { regionId } : undefined, { staleTime: 60_000 });
  // only active shops can have a price (the server refuses inactive ones)
  const shops = useApi<Shop[]>('/admin/shops', { limit: 100, status: 1 }, { staleTime: 60_000 });
  const categories = useApi<Category[]>('/categories', { category: kind });
  const targets = useApi<{ games: PriceTarget[] }>(lottery ? '/admin/shop-price-targets' : null, {
    subCategoryId: lottery,
  });
  const overrides = useApi<PriceOverride[]>('/admin/shop-price-overrides');
  const refresh = ['/admin/shop-price-overrides'];
  const save = useApiMutation(
    (values: PriceForm) => {
      const [gameType, priceId] = values.target.split('|');
      return put('/admin/shop-price-overrides', {
        scopeType: values.scopeType,
        scopeId: values.scopeId,
        subCategoryId: values.subCategoryId,
        gameType,
        priceId: Number(priceId),
        ticketPrice: values.ticketPrice.trim(),
      });
    },
    {
      refresh,
      done: (r) => {
        const d = r.data as { created?: boolean; ticketPrice?: string } | undefined;
        return `${d?.created ? 'Location price added' : 'Location price updated'}: ${money(d?.ticketPrice)}`;
      },
      quiet: true,
    },
  );
  const remove = useApiMutation((id: number) => del(`/admin/shop-price-overrides/${id}`), {
    refresh,
    done: 'Location price removed',
    quiet: true,
  });

  const scopeOptions =
    scopeType === 'region'
      ? (regions.data?.data ?? []).map((r) => ({ value: r.id, label: r.name }))
      : scopeType === 'area'
        ? (areas.data?.data ?? []).map((a) => ({ value: a.id, label: a.name }))
        : (shops.data?.data ?? []).map((s) => ({ value: s.id, label: `${s.shopName} (${s.uniqueName})` }));
  const targetOptions = (targets.data?.data.games ?? []).map((t) => ({
    value: targetKey(t.gameType, t.priceId),
    label: `${t.gameType === '3D' || t.gameType === '4D' ? `${t.gameType} · ${t.name}` : t.name}${
      t.defaultPrice ? ` (default ${money(t.defaultPrice)})` : ''
    }`,
  }));

  const open = (row: PriceOverride | 'new') => {
    const r = row === 'new' ? null : row;
    setScopeType(r?.scopeType ?? 'region');
    setRegionId(r?.regionId ?? undefined);
    setKind(r?.gameType === 'KUBERA' ? 'kubera' : 'digits');
    setLottery(r?.subCategoryId);
    setEditing(row);
  };
  const initialValues: Partial<PriceForm> =
    editing && editing !== 'new'
      ? {
          scopeType: editing.scopeType,
          scopeId: editing.scopeId,
          regionId: editing.regionId ?? undefined,
          kind: editing.gameType === 'KUBERA' ? 'kubera' : 'digits',
          subCategoryId: editing.subCategoryId,
          target: targetKey(editing.gameType, editing.priceId),
          ticketPrice: Number(editing.ticketPrice).toFixed(2),
        }
      : { scopeType: 'region', kind: 'digits' };

  return (
    <>
      <PageHeader
        description="Set location-specific ticket prices. The most specific price wins: shop, then area, then region, then the existing default."
        actions={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => open('new')}>
            Set ticket price
          </Button>
        }
      />
      <Card className="panel-card" variant="borderless">
        {overrides.error ? <ErrorAlert error={overrides.error} /> : null}
        <Table<PriceOverride>
          rowKey="id"
          size="middle"
          loading={overrides.isFetching}
          dataSource={overrides.data?.data ?? []}
          pagination={clientPaging}
          locale={{ emptyText: 'No location-specific prices yet' }}
          columns={[
            {
              title: 'Location',
              render: (_, r) => (
                <span>
                  <Tag>{SCOPE_LABEL[r.scopeType]}</Tag>
                  {r.scopeName ?? `#${r.scopeId}`}
                </span>
              ),
            },
            { title: 'Lottery', render: (_, r) => r.subCategoryName ?? `#${r.subCategoryId}` },
            {
              title: 'Game',
              render: (_, r) =>
                r.gameType === '3D' || r.gameType === '4D'
                  ? `${r.gameType} · ${r.tierName ?? `tier #${r.priceId}`}`
                  : r.gameType === 'KUBERA'
                    ? 'Kubera'
                    : r.gameType,
            },
            { title: 'Ticket price', dataIndex: 'ticketPrice', align: 'right', render: money },
            {
              title: '',
              className: 'nowrap',
              align: 'right',
              render: (_, row) => (
                <Space>
                  <Tooltip title="Change this price">
                    <Button size="small" icon={<EditOutlined />} aria-label="Change price" onClick={() => open(row)} />
                  </Tooltip>
                  <Tooltip title="Remove ticket price override">
                    <Button
                      danger
                      size="small"
                      icon={<DeleteOutlined />}
                      aria-label="Remove ticket price override"
                      onClick={() =>
                        confirm({
                          title: 'Remove this location price?',
                          content: 'The shop will use the next matching location price or its default.',
                          okText: 'Remove',
                          danger: true,
                          done: 'Location price removed',
                          action: () => remove.mutateAsync(row.id),
                        })
                      }
                    />
                  </Tooltip>
                </Space>
              ),
            },
          ]}
        />
      </Card>
      <FormModal<PriceForm>
        open={editing !== null}
        title={editing === 'new' ? 'Set location ticket price' : 'Change location ticket price'}
        okText="Save price"
        initialValues={initialValues}
        onClose={() => setEditing(null)}
        onSubmit={(values) => save.mutateAsync(values)}
      >
        {(form) => (
          <>
            <Form.Item name="scopeType" label="Apply to" rules={[{ required: true }]}>
              <Select
                disabled={editing !== 'new'}
                options={[
                  { value: 'region', label: 'Region' },
                  { value: 'area', label: 'Area' },
                  { value: 'shop', label: 'Shop' },
                ]}
                onChange={(value: PriceForm['scopeType']) => {
                  setScopeType(value);
                  setRegionId(undefined);
                  form.setFieldsValue({ scopeId: undefined, regionId: undefined });
                }}
              />
            </Form.Item>
            {scopeType === 'area' ? (
              <Form.Item name="regionId" label="Region" rules={[{ required: true, message: 'Choose the region' }]}>
                <Select
                  disabled={editing !== 'new'}
                  options={(regions.data?.data ?? []).map((r) => ({ value: r.id, label: r.name }))}
                  onChange={(value: number) => {
                    setRegionId(value);
                    form.setFieldValue('scopeId', undefined);
                  }}
                />
              </Form.Item>
            ) : null}
            <Form.Item
              name="scopeId"
              label={SCOPE_LABEL[scopeType]}
              rules={[{ required: true, message: `Choose the ${scopeType}` }]}
            >
              <Select
                showSearch={{ optionFilterProp: 'label' }}
                disabled={editing !== 'new' || (scopeType === 'area' && !regionId)}
                loading={regions.isLoading || areas.isLoading || shops.isLoading}
                options={scopeOptions}
                notFoundContent={scopeType === 'shop' ? 'No active shops' : undefined}
              />
            </Form.Item>
            <Form.Item name="kind" label="Lottery type" rules={[{ required: true }]}>
              <Select
                disabled={editing !== 'new'}
                options={[
                  { value: 'digits', label: 'Digit games (1D, 2D, 3D, 4D)' },
                  { value: 'kubera', label: 'Kubera' },
                ]}
                onChange={(value: PriceForm['kind']) => {
                  setKind(value);
                  setLottery(undefined);
                  form.setFieldsValue({ subCategoryId: undefined, target: undefined });
                }}
              />
            </Form.Item>
            {categories.error ? <ErrorAlert error={categories.error} /> : null}
            <Form.Item name="subCategoryId" label="Lottery" rules={[{ required: true, message: 'Choose a lottery' }]}>
              <Select
                showSearch={{ optionFilterProp: 'label' }}
                disabled={editing !== 'new'}
                loading={categories.isLoading}
                options={(categories.data?.data ?? []).map((category) => ({
                  value: category.id,
                  label: category.name,
                }))}
                onChange={(value: number) => {
                  setLottery(value);
                  form.setFieldValue('target', undefined);
                }}
              />
            </Form.Item>
            {targets.error ? <ErrorAlert error={targets.error} /> : null}
            <Form.Item
              name="target"
              label="Game and tier"
              rules={[{ required: true, message: 'Choose the game (and 3D / 4D tier)' }]}
              extra={lottery ? undefined : 'Choose the lottery first.'}
            >
              <Select
                disabled={editing !== 'new' || !lottery}
                loading={targets.isFetching}
                options={targetOptions}
                notFoundContent={lottery ? 'This lottery has no admin price table yet' : undefined}
              />
            </Form.Item>
            <Form.Item
              name="ticketPrice"
              label="Ticket price (₹)"
              rules={[
                { required: true, message: 'Enter the ticket price' },
                { pattern: PRICE_PATTERN, message: 'Use an amount with at most 2 decimals' },
                {
                  validator: (_, value: string) =>
                    !value || Number(value) > 0
                      ? Promise.resolve()
                      : Promise.reject(new Error('Price must be greater than zero')),
                },
              ]}
            >
              <Input inputMode="decimal" />
            </Form.Item>
            {editing !== 'new' ? (
              <Alert
                type="info"
                showIcon
                title="Only the price can change here. To move it to another place or game, remove it and add a new one."
              />
            ) : null}
          </>
        )}
      </FormModal>
    </>
  );
}
