import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { Button, Card, Form, Input, InputNumber, Select, Tooltip } from 'antd';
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

interface PriceOverride {
  id: number;
  scopeType: 'shop' | 'area' | 'region';
  scopeId: number;
  scopeName: string | null;
  subCategoryId: number;
  subCategoryName: string | null;
  gameType: string;
  priceId: number;
  ticketPrice: string;
}

interface PriceForm {
  scopeType: 'shop' | 'area' | 'region';
  scopeId: number;
  regionId?: number;
  subCategoryId: number;
  gameType: '1D' | '2D' | '3D' | '4D' | 'KUBERA';
  priceId?: number;
  ticketPrice: string;
}

/** Location-level shop prices; the most specific override takes precedence. */
export function ShopPricingPage() {
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [scopeType, setScopeType] = useState<PriceForm['scopeType']>('region');
  const [regionId, setRegionId] = useState<number | undefined>();
  const [gameType, setGameType] = useState<PriceForm['gameType']>('1D');
  const regions = useApi<Region[]>('/admin/shop-regions', undefined, { staleTime: 60_000 });
  const areas = useApi<Area[]>('/admin/shop-areas', regionId ? { regionId } : undefined, { staleTime: 60_000 });
  const shops = useApi<Shop[]>('/admin/shops', { limit: 100 }, { staleTime: 60_000 });
  const categories = useApi<Category[]>('/categories', {
    category: gameType === 'KUBERA' ? 'kubera' : 'digits',
  });
  const overrides = useApi<PriceOverride[]>('/admin/shop-price-overrides');
  const refresh = ['/admin/shop-price-overrides'];
  const save = useApiMutation(
    (values: PriceForm) =>
      put('/admin/shop-price-overrides', {
        ...values,
        priceId: values.gameType === '3D' || values.gameType === '4D' ? (values.priceId ?? 0) : 0,
      }),
    { refresh, done: 'Shop price saved', quiet: true },
  );
  const remove = useApiMutation((id: number) => del(`/admin/shop-price-overrides/${id}`), {
    refresh,
    done: 'Shop price removed',
    quiet: true,
  });

  const scopeOptions =
    scopeType === 'region'
      ? (regions.data?.data ?? []).map((r) => ({ value: r.id, label: r.name }))
      : scopeType === 'area'
        ? (areas.data?.data ?? []).map((a) => ({ value: a.id, label: a.name }))
        : (shops.data?.data ?? []).map((s) => ({ value: s.id, label: `${s.shopName} (${s.uniqueName})` }));

  return (
    <>
      <PageHeader
        description="Set location-specific ticket prices. The most specific price wins: shop, then area, then region, then the existing default."
        actions={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setScopeType('region');
              setRegionId(undefined);
              setGameType('1D');
              setOpen(true);
            }}
          >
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
            { title: 'Location', render: (_, r) => `${r.scopeType}: ${r.scopeName ?? `#${r.scopeId}`}` },
            { title: 'Lottery', render: (_, r) => r.subCategoryName ?? `#${r.subCategoryId}` },
            { title: 'Game', render: (_, r) => `${r.gameType}${r.priceId ? ` · tier #${r.priceId}` : ''}` },
            { title: 'Ticket price', dataIndex: 'ticketPrice', align: 'right', render: money },
            {
              title: '',
              className: 'nowrap',
              align: 'right',
              render: (_, row) => (
                <Tooltip title={'Remove ticket price override'}>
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
                        done: 'Shop price removed',
                        action: () => remove.mutateAsync(row.id),
                      })
                    }
                  />
                </Tooltip>
              ),
            },
          ]}
        />
      </Card>
      <FormModal<PriceForm>
        open={open}
        title="Set location ticket price"
        initialValues={{ scopeType: 'region', gameType: '1D', priceId: 0 }}
        onClose={() => setOpen(false)}
        onSubmit={(values) => save.mutateAsync(values)}
      >
        {(form) => (
          <>
            <Form.Item name="scopeType" label="Apply to" rules={[{ required: true }]}>
              <Select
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
              <Form.Item name="regionId" label="Region" rules={[{ required: true }]}>
                <Select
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
              label={scopeType === 'region' ? 'Region' : scopeType === 'area' ? 'Area' : 'Shop'}
              rules={[{ required: true }]}
            >
              <Select
                showSearch
                optionFilterProp="label"
                disabled={scopeType === 'area' && !regionId}
                options={scopeOptions}
              />
            </Form.Item>
            <Form.Item name="gameType" label="Game" rules={[{ required: true }]}>
              <Select
                options={['1D', '2D', '3D', '4D', 'KUBERA'].map((value) => ({ value, label: value }))}
                onChange={(value: PriceForm['gameType']) => {
                  setGameType(value);
                  form.setFieldsValue({ subCategoryId: undefined, priceId: undefined });
                }}
              />
            </Form.Item>
            {categories.error ? <ErrorAlert error={categories.error} /> : null}
            <Form.Item name="subCategoryId" label="Lottery" rules={[{ required: true, message: 'Choose a lottery' }]}>
              <Select
                showSearch
                optionFilterProp="label"
                options={(categories.data?.data ?? []).map((category) => ({
                  value: category.id,
                  label: category.name,
                }))}
              />
            </Form.Item>
            {gameType === '3D' || gameType === '4D' ? (
              <Form.Item
                name="priceId"
                label="Price tier id"
                rules={[{ required: true, type: 'number', min: 1 }]}
                extra="Use the tier id from the admin price table."
              >
                <InputNumber min={1} precision={0} style={{ width: '100%' }} />
              </Form.Item>
            ) : null}
            <Form.Item
              name="ticketPrice"
              label="Ticket price (₹)"
              rules={[
                { required: true },
                {
                  pattern: /^\d{1,8}(\.\d{1,2})?$/,
                  message: 'Use an amount with at most 2 decimals',
                },
                {
                  validator: (_, value: string) =>
                    Number(value) > 0
                      ? Promise.resolve()
                      : Promise.reject(new Error('Price must be greater than zero')),
                },
              ]}
            >
              <Input inputMode="decimal" />
            </Form.Item>
          </>
        )}
      </FormModal>
    </>
  );
}
