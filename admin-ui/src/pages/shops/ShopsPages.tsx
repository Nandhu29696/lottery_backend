import {
  CheckCircleFilled,
  ClockCircleOutlined,
  InboxOutlined,
  MobileOutlined,
  CloseCircleOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  PlusOutlined,
  StopOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  DatePicker,
  Form,
  Input,
  Row,
  Segmented,
  Select,
  Space,
  Switch,
  Tag,
  Tooltip,
} from 'antd';
import { Table } from '../../components/ExcelTable';
import dayjs, { type Dayjs } from 'dayjs';
import { useState, type ReactNode } from 'react';
import { download } from '../../api/client';
import { del, patch, post, put, useApi, useApiMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { FormModal, fromDate, PageHeader, useBrands } from '../../components/common';
import { ErrorAlert } from '../../components/ErrorAlert';
import { useConfirm } from '../../components/useConfirm';
import { messageOf } from '../../lib/errors';
import { count, date, dateTime, money, time } from '../../lib/format';
import { PAGE_SIZE, clientPaging } from '../../components/paging';

/*
 * Plan P4 (CUSTOMER_AGENT_SHOP_PLAN.md §3): shop counters that sell to walk-in players.
 * Shops: register, activate / deactivate, move, new device. Regions and areas.
 * Shop sales: what each shop sold (bills, tickets, amount), what it paid its winners,
 * and the balance it owes the company — per shop, draw or day, with tickets and bills.
 */

interface Region {
  id: number;
  name: string;
  status: number;
  areas: number;
  shops: number;
}

export { ShopPricingPage } from './ShopPricingPage';
interface Area {
  id: number;
  name: string;
  regionId: number;
  regionName: string;
  status: number;
  shops: number;
}
interface Shop {
  id: number;
  shopName: string;
  mobile: string;
  uniqueName: string;
  regionId: number;
  regionName: string | null;
  areaId: number;
  areaName: string | null;
  agentId: number | null;
  agentName: string | null;
  status: number;
  statusReason: string | null;
  createdAt: string;
  lastLoginAt: string | null;
  archivedAt?: string | null;
  /** owner 2026-12-08: the next sign-in sets the device (old-app shop not signed in yet, or reset) */
  deviceOpen?: boolean;
}
interface ShopAgent {
  id: number;
  name: string;
}

const ACTIVE = {
  1: { label: 'Active', color: 'success', icon: <CheckCircleFilled /> },
  0: { label: 'Not active', color: 'default', icon: <StopOutlined /> },
} as const;

function StatusTag({ status, reason }: { status: number; reason?: string | null }) {
  const view = ACTIVE[status === 1 ? 1 : 0];
  return (
    <Tag color={view.color} icon={view.icon} title={reason ?? undefined}>
      {view.label}
    </Tag>
  );
}

function useRegions() {
  return useApi<Region[]>('/admin/shop-regions', undefined, { staleTime: 60_000 });
}
function useAreas(regionId?: number) {
  return useApi<Area[]>('/admin/shop-areas', regionId ? { regionId } : undefined, { staleTime: 60_000 });
}

/** Region then area: the area list follows the chosen region. */
function PlaceFields({
  form,
}: {
  form: { getFieldValue: (n: string) => unknown; setFieldValue: (n: string, v: unknown) => void };
}) {
  const regions = useRegions();
  const [regionId, setRegionId] = useState<number | undefined>(form.getFieldValue('regionId') as number | undefined);
  const areas = useAreas(regionId);
  return (
    <Row gutter={12}>
      <Col span={12}>
        <Form.Item name="regionId" label="Region" rules={[{ required: true, message: 'Choose a region' }]}>
          <Select
            options={(regions.data?.data ?? []).map((r) => ({ value: r.id, label: r.name }))}
            onChange={(v: number) => {
              setRegionId(v);
              form.setFieldValue('areaId', undefined);
            }}
          />
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item name="areaId" label="Area" rules={[{ required: true, message: 'Choose an area' }]}>
          <Select
            disabled={!regionId}
            options={(areas.data?.data ?? []).map((a) => ({ value: a.id, label: a.name }))}
          />
        </Form.Item>
      </Col>
    </Row>
  );
}

// ---------------------------------------------------------------------------
// Shops
// ---------------------------------------------------------------------------

export function ShopsPage() {
  const { identity } = useAuth();
  const canEdit = can(identity, ['shops.manage']);
  const confirm = useConfirm();
  const [q, setQ] = useState('');
  const [regionId, setRegionId] = useState<number | undefined>();
  // status filter: -1 all, 0 waiting / not active, 1 active, 'archived' archived shops (owner 2026-12-08)
  const [status, setStatus] = useState<number | 'archived' | undefined>();
  // owner 2026-12-08 (option A): remembered switch that hides not-active shops
  const [hideInactive, setHideInactive] = useState(() => localStorage.getItem('shops.hideInactive') === '1');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const regions = useRegions();
  const archivedView = status === 'archived';
  const shops = useApi<Shop[]>(
    '/admin/shops',
    {
      q: q || undefined,
      regionId,
      status: archivedView ? undefined : hideInactive ? 1 : status,
      archived: archivedView ? 'only' : undefined,
      page,
      limit,
    },
    { placeholderData: (p) => p },
  );
  // owner 2026-12-09: server setting SHOP_DEVICE_CHECK (update = every sign-in saves the phone)
  const deviceUpdating = shops.data?.meta?.deviceCheck === 'update';
  const agents = useApi<ShopAgent[]>(canEdit ? '/admin/shop-agents' : null, undefined, { staleTime: 60_000 });
  const [editing, setEditing] = useState<Shop | null>(null);
  const [adding, setAdding] = useState(false);
  const refresh = ['/admin/shops', '/admin/shop-regions', '/admin/shop-areas'];
  const save = useApiMutation(
    (v: { id: number; body: Record<string, unknown> }) => patch(`/admin/shops/${v.id}`, v.body),
    {
      refresh,
      done: 'Shop saved',
      quiet: true,
    },
  );
  const create = useApiMutation((body: Record<string, unknown>) => post('/admin/shops', body), {
    refresh,
    done: 'Shop registered',
    quiet: true,
  });
  const assignAgent = useApiMutation(
    (v: { shopId: number; agentId: number | null }) => patch(`/admin/shops/${v.shopId}/agent`, { agentId: v.agentId }),
    { refresh: ['/admin/shops'], done: 'Shop assignment saved', quiet: true },
  );

  const toggle = (shop: Shop) =>
    confirm({
      title: shop.status === 1 ? `Deactivate ${shop.shopName}?` : `Activate ${shop.shopName}?`,
      content:
        shop.status === 1
          ? 'The shop is signed out by its app and cannot sell until it is activated again. Tickets already sold stay valid.'
          : 'The shop can sign in and sell tickets.',
      okText: shop.status === 1 ? 'Deactivate' : 'Activate',
      danger: shop.status === 1,
      action: () =>
        patch(`/admin/shops/${shop.id}`, { status: shop.status === 1 ? 0 : 1 }).then(() => void shops.refetch()),
      done: shop.status === 1 ? 'Shop deactivated' : 'Shop activated',
    });

  // owner 2026-12-08: only a shop that never sold can be deleted; the server refuses the others
  // and its message says what blocks the delete
  const remove = (shop: Shop) =>
    confirm({
      title: `Delete ${shop.shopName}?`,
      content:
        'Only a shop that never sold can be deleted, for example a wrong or test registration. Its account, prices and sign-in are removed and its mobile number and unique name can be registered again. A shop with sales cannot be deleted: archive it to hide it from the lists, or deactivate it.',
      okText: 'Delete',
      danger: true,
      action: () => del(`/admin/shops/${shop.id}`).then(() => void shops.refetch()),
      done: 'Shop deleted',
    });

  // owner 2026-12-08 (option C): archive hides the shop from lists and dropdowns; its sales stay in the reports
  const archive = (shop: Shop) =>
    confirm({
      title: `Archive ${shop.shopName}?`,
      content:
        'The shop is deactivated and signed out, and it no longer shows in the shop list, the shop dropdowns or its agent’s shop list. Its bills, tickets and old-system sales stay in every report. You can restore it from the “Archived” filter.',
      okText: 'Archive',
      danger: true,
      action: () => post(`/admin/shops/${shop.id}/archive`, {}).then(() => void shops.refetch()),
      done: 'Shop archived',
    });
  // owner 2026-12-08 (option 1): the shop's next sign-in sets the device, e.g. after a phone change
  const resetDevice = (shop: Shop) =>
    confirm({
      title: `Reset the device of ${shop.shopName}?`,
      content:
        'The shop is signed out. The next sign-in with its mobile number is accepted from any phone, and that phone becomes the shop’s device. Use it when the shop changes phone. Only an active shop can sign in.',
      okText: 'Reset device',
      action: () => post(`/admin/shops/${shop.id}/reset-device`, {}).then(() => void shops.refetch()),
      done: 'Device reset: the next sign-in sets it',
    });
  const restore = (shop: Shop) =>
    confirm({
      title: `Restore ${shop.shopName}?`,
      content: 'The shop shows in the lists again as not active. Activate it when it should sell again.',
      okText: 'Restore',
      action: () => post(`/admin/shops/${shop.id}/restore`, {}).then(() => void shops.refetch()),
      done: 'Shop restored',
    });

  return (
    <>
      <PageHeader
        description="Shop counters that sell tickets to walk-in players. A shop registers from its app and can sell only after it is activated here. It signs in with its mobile number and phone (device id)."
        actions={
          canEdit ? (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setAdding(true)}>
              Register shop
            </Button>
          ) : null
        }
      />
      <Card className="panel-card" variant="borderless">
        <Space wrap style={{ marginBottom: 16 }}>
          <Input.Search
            allowClear
            placeholder="Name, mobile or code"
            style={{ width: 240 }}
            onSearch={(v) => {
              setQ(v.trim());
              setPage(1);
            }}
          />
          <Select
            allowClear
            placeholder="All regions"
            style={{ width: 180 }}
            value={regionId}
            onChange={(v) => {
              setRegionId(v);
              setPage(1);
            }}
            options={(regions.data?.data ?? []).map((r) => ({ value: r.id, label: r.name }))}
          />
          <Segmented<number | string>
            value={status ?? -1}
            onChange={(v) => {
              setStatus(v === -1 ? undefined : v === 'archived' ? 'archived' : (v as number));
              setPage(1);
            }}
            options={[
              { value: -1, label: 'All' },
              { value: 0, label: 'Waiting / not active', disabled: hideInactive },
              { value: 1, label: 'Active' },
              { value: 'archived', label: 'Archived' },
            ]}
          />
          <Space size={6}>
            <Switch
              size="small"
              checked={hideInactive}
              disabled={archivedView}
              onChange={(on) => {
                setHideInactive(on);
                localStorage.setItem('shops.hideInactive', on ? '1' : '0');
                if (on && status === 0) setStatus(undefined);
                setPage(1);
              }}
              aria-label="Hide inactive shops"
            />
            <span className={archivedView ? 'muted' : undefined}>Hide inactive shops</span>
          </Space>
        </Space>
        {deviceUpdating ? (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 12 }}
            message="Device check is off for now: every sign-in of an active shop is accepted and saves the phone it came from."
            description="This lets shops move from the old app. After 3–4 days, when the shops have signed in, the server setting SHOP_DEVICE_CHECK is set to strict; from then on only the saved phone can sign in."
          />
        ) : null}
        {shops.error ? <ErrorAlert error={shops.error} /> : null}
        <Table<Shop>
          rowKey="id"
          size="middle"
          loading={shops.isFetching}
          excel={{
            source: {
              path: '/admin/shops',
              query: {
                q: q || undefined,
                regionId,
                status: archivedView ? undefined : hideInactive ? 1 : status,
                archived: archivedView ? 'only' : undefined,
              },
            },
          }}
          dataSource={shops.data?.data ?? []}
          scroll={{ x: 'max-content' }}
          pagination={{
            current: page,
            pageSize: limit,
            total: (shops.data?.meta?.total as number | undefined) ?? 0,
            showSizeChanger: true,
            onChange: (p, s) => {
              setPage(p);
              setLimit(s);
            },
          }}
          locale={{
            emptyText: archivedView
              ? 'No archived shops.'
              : 'No shops yet. Shops register from the Sri Chakra app, or with “Register shop”.',
          }}
          columns={[
            {
              title: 'Shop / mobile',
              render: (_, s) => (
                <div style={{ minWidth: 150, maxWidth: 200, whiteSpace: 'normal' }}>
                  <b>{s.shopName}</b>
                  <div className="nowrap" style={{ marginTop: 4 }}>
                    <Tag>{s.uniqueName}</Tag>
                    <span className="tabular muted">{s.mobile}</span>
                  </div>
                </div>
              ),
            },
            {
              title: 'Region / area',
              render: (_, s) => (
                <div style={{ minWidth: 110, maxWidth: 180, whiteSpace: 'normal' }}>
                  {s.regionName ?? '—'}
                  <div className="muted" style={{ fontSize: 12 }}>
                    {s.areaName ?? '—'}
                  </div>
                </div>
              ),
            },
            {
              title: 'Agent',
              render: (_, s) =>
                canEdit ? (
                  <Select
                    allowClear
                    placeholder="Unassigned"
                    value={s.agentId ?? undefined}
                    style={{ width: 150 }}
                    options={(agents.data?.data ?? []).map((agent) => ({
                      value: agent.id,
                      label: agent.name,
                    }))}
                    onChange={(agentId: number | undefined) =>
                      assignAgent.mutate({ shopId: s.id, agentId: agentId ?? null })
                    }
                    aria-label={`Assign agent for ${s.shopName}`}
                  />
                ) : (
                  (s.agentName ?? '—')
                ),
            },
            {
              title: 'Status',
              className: 'nowrap',
              render: (_, s) =>
                s.archivedAt ? (
                  <Tag icon={<InboxOutlined />} title={s.statusReason ?? undefined}>
                    Archived {date(s.archivedAt)}
                  </Tag>
                ) : (
                  <StatusTag status={s.status} reason={s.statusReason} />
                ),
            },
            {
              title: 'Registered / last sign-in',
              className: 'nowrap',
              render: (_, s) => (
                <div>
                  {date(s.createdAt)}
                  <div className="muted" style={{ fontSize: 12 }}>
                    {s.lastLoginAt ? `Signed in ${dateTime(s.lastLoginAt)}` : 'Never signed in'}
                  </div>
                  {s.deviceOpen && !s.archivedAt && !deviceUpdating ? (
                    <Tooltip title="The next sign-in with this shop’s mobile number sets its device (old-app shop not signed in yet, or device reset)">
                      <Tag icon={<MobileOutlined />} color="warning" style={{ marginTop: 4 }}>
                        Next sign-in sets device
                      </Tag>
                    </Tooltip>
                  ) : null}
                </div>
              ),
            },
            ...(canEdit
              ? [
                  {
                    title: 'Actions',
                    align: 'right' as const,
                    fixed: 'right' as const,
                    className: 'nowrap',
                    render: (_: unknown, s: Shop) =>
                      s.archivedAt ? (
                        <Button size="small" style={{ minWidth: 92 }} onClick={() => restore(s)}>
                          Restore
                        </Button>
                      ) : (
                        <Space size={6} wrap={false}>
                          <Button
                            size="small"
                            style={{ minWidth: 92 }}
                            onClick={() => toggle(s)}
                            danger={s.status === 1}
                          >
                            {s.status === 1 ? 'Deactivate' : 'Activate'}
                          </Button>
                          <Tooltip title={`Edit ${s.shopName}`}>
                            <Button
                              size="small"
                              icon={<EditOutlined />}
                              aria-label={`Edit ${s.shopName}`}
                              onClick={() => setEditing(s)}
                            />
                          </Tooltip>
                          <Tooltip title={`Reset device of ${s.shopName}: its next sign-in sets the phone`}>
                            <Button
                              size="small"
                              icon={<MobileOutlined />}
                              aria-label={`Reset device of ${s.shopName}`}
                              onClick={() => resetDevice(s)}
                            />
                          </Tooltip>
                          <Tooltip title={`Archive ${s.shopName}: hide it from lists, keep its sales in reports`}>
                            <Button
                              size="small"
                              icon={<InboxOutlined />}
                              aria-label={`Archive ${s.shopName}`}
                              onClick={() => archive(s)}
                            />
                          </Tooltip>
                          <Tooltip title={`Delete ${s.shopName} (only a shop that never sold)`}>
                            <Button
                              size="small"
                              danger
                              icon={<DeleteOutlined />}
                              aria-label={`Delete ${s.shopName}`}
                              onClick={() => remove(s)}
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

      <FormModal<{ shopName: string; regionId: number; areaId: number; deviceId?: string; statusReason?: string }>
        open={editing !== null}
        title={editing ? `Edit ${editing.shopName}` : ''}
        initialValues={
          editing
            ? {
                shopName: editing.shopName,
                regionId: editing.regionId,
                areaId: editing.areaId,
                statusReason: editing.statusReason ?? undefined,
              }
            : undefined
        }
        onClose={() => setEditing(null)}
        onSubmit={(v) =>
          save.mutateAsync({
            id: editing!.id,
            body: {
              shopName: v.shopName,
              regionId: v.regionId,
              areaId: v.areaId,
              statusReason: v.statusReason?.trim() || null,
              ...(v.deviceId?.trim() ? { deviceId: v.deviceId.trim() } : {}),
            },
          })
        }
      >
        {(form) => (
          <>
            <Form.Item name="shopName" label="Shop name" rules={[{ required: true, min: 2, max: 50 }]}>
              <Input />
            </Form.Item>
            <PlaceFields form={form as never} />
            <Form.Item
              name="deviceId"
              label="New device id"
              extra="Only when the shop moves to another phone: the 6-character id the app shows. The old phone can no longer sign in."
            >
              <Input placeholder="Leave empty to keep the current phone" maxLength={64} />
            </Form.Item>
            <Form.Item name="statusReason" label="Note (why active / not active)">
              <Input maxLength={200} />
            </Form.Item>
          </>
        )}
      </FormModal>

      <FormModal<{
        name: string;
        mobile: string;
        deviceId: string;
        uniqueName: string;
        regionId: number;
        areaId: number;
        activate: boolean;
      }>
        open={adding}
        title="Register shop"
        okText="Register"
        initialValues={{ activate: true }}
        onClose={() => setAdding(false)}
        onSubmit={(v) => create.mutateAsync({ ...v, uniqueName: v.uniqueName.toUpperCase() })}
      >
        {(form) => (
          <>
            <Row gutter={12}>
              <Col span={14}>
                <Form.Item name="name" label="Shop name" rules={[{ required: true, min: 2, max: 50 }]}>
                  <Input />
                </Form.Item>
              </Col>
              <Col span={10}>
                <Form.Item
                  name="uniqueName"
                  label="Code (on bills)"
                  rules={[{ required: true, pattern: /^[A-Za-z0-9]{3}$/, message: '3 letters or digits' }]}
                >
                  <Input maxLength={3} style={{ textTransform: 'uppercase' }} />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item
                  name="mobile"
                  label="Mobile"
                  rules={[{ required: true, pattern: /^\d{10}$/, message: '10 digits' }]}
                >
                  <Input inputMode="numeric" maxLength={10} />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item name="deviceId" label="Device id" rules={[{ required: true, min: 4, max: 64 }]}>
                  <Input />
                </Form.Item>
              </Col>
            </Row>
            <PlaceFields form={form as never} />
            <Form.Item name="activate" label="Active at once" valuePropName="checked">
              <Switch />
            </Form.Item>
          </>
        )}
      </FormModal>
    </>
  );
}

// ---------------------------------------------------------------------------
// Regions and areas
// ---------------------------------------------------------------------------

export function ShopRegionsPage() {
  const { identity } = useAuth();
  const canEdit = can(identity, ['shops.manage']);
  const confirm = useConfirm();
  const regions = useRegions();
  const [regionId, setRegionId] = useState<number | undefined>();
  const areas = useAreas(regionId);
  const [regionForm, setRegionForm] = useState<Region | 'new' | null>(null);
  const [areaForm, setAreaForm] = useState<Area | 'new' | null>(null);
  const refresh = ['/admin/shop-regions', '/admin/shop-areas', '/admin/shops'];
  const saveRegion = useApiMutation(
    (v: { name: string; status: boolean }) => {
      const body = { name: v.name, status: v.status ? 1 : 0 };
      return regionForm === 'new'
        ? post('/admin/shop-regions', body)
        : put(`/admin/shop-regions/${(regionForm as Region).id}`, body);
    },
    { refresh, done: 'Region saved', quiet: true },
  );
  const saveArea = useApiMutation(
    (v: { name: string; regionId: number; status: boolean }) => {
      const body = { name: v.name, regionId: v.regionId, status: v.status ? 1 : 0 };
      return areaForm === 'new'
        ? post('/admin/shop-areas', body)
        : put(`/admin/shop-areas/${(areaForm as Area).id}`, body);
    },
    { refresh, done: 'Area saved', quiet: true },
  );
  const remove = (kind: 'region' | 'area', id: number, name: string) =>
    confirm({
      title: `Delete ${name}?`,
      content: 'Only possible while nothing uses it. Otherwise deactivate it: it is then hidden from the shop app.',
      okText: 'Delete',
      danger: true,
      action: () =>
        del(kind === 'region' ? `/admin/shop-regions/${id}` : `/admin/shop-areas/${id}`).then(() => {
          void regions.refetch();
          void areas.refetch();
        }),
      done: 'Deleted',
    });
  const statusColumn = {
    title: 'Status',
    width: 120,
    render: (_: unknown, r: { status: number }) => <StatusTag status={r.status} />,
  };

  return (
    <>
      <PageHeader description="Where shops are. A shop picks its region and area when it registers in the app; inactive regions and areas are not offered." />
      <Row gutter={[16, 16]}>
        <Col xs={24} xxl={10}>
          <Card
            className="panel-card"
            variant="borderless"
            title="Regions"
            extra={
              canEdit ? (
                <Button icon={<PlusOutlined />} onClick={() => setRegionForm('new')}>
                  Add region
                </Button>
              ) : null
            }
          >
            {regions.error ? <ErrorAlert error={regions.error} /> : null}
            <Table<Region>
              rowKey="id"
              size="small"
              loading={regions.isLoading}
              dataSource={regions.data?.data ?? []}
              pagination={clientPaging}
              scroll={{ x: 'max-content' }}
              rowClassName={(r) => (r.id === regionId ? 'ant-table-row-selected' : '')}
              onRow={(r) => ({
                onClick: () => setRegionId(r.id === regionId ? undefined : r.id),
                style: { cursor: 'pointer' },
              })}
              columns={[
                { title: 'Region', dataIndex: 'name' },
                { title: 'Areas', dataIndex: 'areas', align: 'right', render: count },
                { title: 'Shops', dataIndex: 'shops', align: 'right', render: count },
                statusColumn,
                ...(canEdit
                  ? [
                      {
                        title: '',
                        className: 'nowrap',
                        key: 'actions',
                        width: 92,
                        fixed: 'right' as const,
                        align: 'right' as const,
                        render: (_: unknown, r: Region) => (
                          <Space size={6} onClick={(e) => e.stopPropagation()}>
                            <Tooltip title={'Edit'}>
                              <Button
                                size="small"
                                icon={<EditOutlined />}
                                aria-label="Edit"
                                onClick={() => setRegionForm(r)}
                              />
                            </Tooltip>
                            <Tooltip title={'Delete'}>
                              <Button
                                size="small"
                                icon={<DeleteOutlined />}
                                aria-label="Delete"
                                danger
                                onClick={() => remove('region', r.id, r.name)}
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
        </Col>
        <Col xs={24} xxl={14}>
          <Card
            className="panel-card"
            variant="borderless"
            title={
              regionId
                ? `Areas · ${regions.data?.data.find((r) => r.id === regionId)?.name ?? ''}`
                : 'Areas · all regions'
            }
            extra={
              canEdit ? (
                <Button
                  icon={<PlusOutlined />}
                  onClick={() => setAreaForm('new')}
                  disabled={!regions.data?.data.length}
                >
                  Add area
                </Button>
              ) : null
            }
          >
            {areas.error ? <ErrorAlert error={areas.error} /> : null}
            <Table<Area>
              rowKey="id"
              size="small"
              loading={areas.isLoading}
              dataSource={areas.data?.data ?? []}
              pagination={clientPaging}
              scroll={{ x: 'max-content' }}
              columns={[
                { title: 'Area', dataIndex: 'name' },
                { title: 'Region', dataIndex: 'regionName' },
                { title: 'Shops', dataIndex: 'shops', align: 'right', render: count },
                statusColumn,
                ...(canEdit
                  ? [
                      {
                        title: '',
                        className: 'nowrap',
                        key: 'actions',
                        width: 92,
                        fixed: 'right' as const,
                        align: 'right' as const,
                        render: (_: unknown, a: Area) => (
                          <Space size={6}>
                            <Tooltip title={'Edit'}>
                              <Button
                                size="small"
                                icon={<EditOutlined />}
                                aria-label="Edit"
                                onClick={() => setAreaForm(a)}
                              />
                            </Tooltip>
                            <Tooltip title={'Delete'}>
                              <Button
                                size="small"
                                icon={<DeleteOutlined />}
                                aria-label="Delete"
                                danger
                                onClick={() => remove('area', a.id, a.name)}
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
        </Col>
      </Row>

      <FormModal<{ name: string; status: boolean }>
        open={regionForm !== null}
        title={regionForm === 'new' ? 'Add region' : 'Edit region'}
        initialValues={
          regionForm && regionForm !== 'new'
            ? { name: regionForm.name, status: regionForm.status === 1 }
            : { status: true }
        }
        onClose={() => setRegionForm(null)}
        onSubmit={(v) => saveRegion.mutateAsync(v)}
      >
        {() => (
          <>
            <Form.Item name="name" label="Name" rules={[{ required: true, min: 2, max: 100 }]}>
              <Input />
            </Form.Item>
            <Form.Item name="status" label="Active" valuePropName="checked">
              <Switch />
            </Form.Item>
          </>
        )}
      </FormModal>
      <FormModal<{ name: string; regionId: number; status: boolean }>
        open={areaForm !== null}
        title={areaForm === 'new' ? 'Add area' : 'Edit area'}
        initialValues={
          areaForm && areaForm !== 'new'
            ? { name: areaForm.name, regionId: areaForm.regionId, status: areaForm.status === 1 }
            : { status: true, regionId }
        }
        onClose={() => setAreaForm(null)}
        onSubmit={(v) => saveArea.mutateAsync(v)}
      >
        {() => (
          <>
            <Form.Item name="regionId" label="Region" rules={[{ required: true, message: 'Choose a region' }]}>
              <Select options={(regions.data?.data ?? []).map((r) => ({ value: r.id, label: r.name }))} />
            </Form.Item>
            <Form.Item name="name" label="Name" rules={[{ required: true, min: 2, max: 100 }]}>
              <Input />
            </Form.Item>
            <Form.Item name="status" label="Active" valuePropName="checked">
              <Switch />
            </Form.Item>
          </>
        )}
      </FormModal>
    </>
  );
}

// ---------------------------------------------------------------------------
// Shop sales
// ---------------------------------------------------------------------------

type View = 'shop' | 'area' | 'region' | 'draw' | 'day' | 'game' | 'tickets' | 'bills';
type Group = 'shop' | 'area' | 'region' | 'draw' | 'day' | 'game';
const GROUPS: View[] = ['shop', 'area', 'region', 'draw', 'day', 'game'];
type Result = 'won' | 'not_won' | 'waiting';
interface SummaryRow {
  areaId?: number | null;
  regionId?: number | null;
  /** game-wise rows: 1D, 2D, 3D, 4D or KUBERA, and the 3D / 4D tier */
  gameType?: string;
  typeId?: number | null;
  typeName?: string | null;
  /** the old shop system's 3D / 4D tickets, whose tier is not recorded */
  oldSystem?: boolean;
  shopId?: number;
  shopName?: string;
  uniqueName?: string;
  regionName?: string | null;
  areaName?: string | null;
  game: string;
  drawId?: number | null;
  /** per-draw rows of the old shop system's imported tickets */
  history?: boolean;
  historyDrawId?: number;
  drawDate?: string;
  drawTime?: string;
  lottery?: string | null;
  declared?: boolean;
  bills: number;
  tickets: number;
  sales: string;
  winnings: string;
  balance: string;
}
interface Summary {
  rows: SummaryRow[];
  totals: { sales: string; winnings: string; balance: string; tickets: number; bills: number };
}
interface TicketLine {
  id: number;
  billNo: string;
  shopName: string;
  drawId: number;
  drawDate: string;
  drawTime: string;
  lottery: string | null;
  gameType: string;
  position: string;
  number: string;
  count: number;
  amount: string;
  winnings: string;
  result: Result;
  soldAt: string;
}
interface Bill {
  id: number;
  billNo: string;
  game: string;
  status: 'reserved' | 'sold';
  drawId: number | null;
  total: string;
  lines: number;
  tickets: number;
  reservedAt: string;
  soldAt: string | null;
  shopName: string;
}

const RESULT_VIEW: Record<Result, { label: string; color: string; icon: ReactNode }> = {
  won: { label: 'Won', color: 'success', icon: <CheckCircleFilled /> },
  not_won: { label: 'Not won', color: 'default', icon: <CloseCircleOutlined /> },
  waiting: { label: 'Waiting for result', color: 'processing', icon: <ClockCircleOutlined /> },
};

const PRESETS = [
  { label: 'Today', value: [dayjs(), dayjs()] as [Dayjs, Dayjs] },
  { label: 'Last 7 days', value: [dayjs().subtract(6, 'day'), dayjs()] as [Dayjs, Dayjs] },
  { label: 'Last 30 days', value: [dayjs().subtract(29, 'day'), dayjs()] as [Dayjs, Dayjs] },
];

const gameLabel = (g: string) => (g === 'digits' ? 'Digits' : g === 'kubera' ? 'Kubera' : 'Digits + Kubera');

export function ShopSalesPage() {
  const { message } = App.useApp();
  const [view, setView] = useState<View>('shop');
  const [game, setGame] = useState<'all' | 'digits' | 'kubera'>('all');
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().subtract(6, 'day'), dayjs()]);
  const [shopId, setShopId] = useState<number | undefined>();
  const [agentId, setAgentId] = useState<number | undefined>();
  const [regionId, setRegionId] = useState<number | undefined>();
  const [subCategoryId, setSubCategoryId] = useState<number | undefined>();
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const regions = useRegions();
  const shops = useApi<Shop[]>('/admin/shops', { limit: 100 }, { staleTime: 60_000 });
  const agents = useApi<ShopAgent[]>('/admin/shop-agents', undefined, { staleTime: 60_000 });
  const lineGame = game === 'kubera' ? 'kubera' : 'digits';
  const brands = useBrands();
  const lotteryGame = view === 'tickets' ? lineGame : game;
  const lotteries = (brands.data?.data ?? []).filter((b) =>
    lotteryGame === 'all' ? b.kind !== 'state' : b.kind === lotteryGame,
  );

  const filter = { from: fromDate(range[0]), to: fromDate(range[1]), shopId, regionId, agentId, subCategoryId };
  const isSummary = GROUPS.includes(view);
  const summary = useApi<Summary>(
    isSummary ? '/admin/shop-reports/summary' : null,
    { ...filter, game, group: view },
    { placeholderData: (p) => p },
  );
  const tickets = useApi<TicketLine[]>(
    view === 'tickets' ? '/admin/shop-reports/tickets' : null,
    { ...filter, game: lineGame, page, limit },
    { placeholderData: (p) => p },
  );
  const bills = useApi<Bill[]>(
    view === 'bills' ? '/admin/shop-reports/bills' : null,
    { ...filter, game: game === 'all' ? undefined : game, page, limit },
    { placeholderData: (p) => p },
  );
  const active = isSummary ? summary : view === 'tickets' ? tickets : bills;
  const path = isSummary ? '/admin/shop-reports/summary' : `/admin/shop-reports/${view}`;
  const csvQuery = isSummary
    ? { ...filter, game, group: view }
    : view === 'tickets'
      ? { ...filter, game: lineGame }
      : { ...filter, game: game === 'all' ? undefined : game };
  const t = summary.data?.data.totals;
  const paging = (total: number) => ({
    current: page,
    pageSize: limit,
    total,
    showSizeChanger: true,
    onChange: (p: number, s: number) => {
      setPage(p);
      setLimit(s);
    },
  });

  const figures = [
    { title: 'Bills', dataIndex: 'bills', align: 'right' as const, render: count },
    { title: 'Tickets', dataIndex: 'tickets', align: 'right' as const, render: count },
    { title: 'Sales', dataIndex: 'sales', align: 'right' as const, render: money },
    { title: 'Winnings paid', dataIndex: 'winnings', align: 'right' as const, render: money },
    {
      title: 'Balance owed',
      dataIndex: 'balance',
      align: 'right' as const,
      render: (v: string) => <b className="tabular">{money(v)}</b>,
    },
  ];
  const firstColumns =
    view === 'shop'
      ? [
          {
            title: 'Shop',
            render: (_: unknown, r: SummaryRow) => (
              <span>
                <b>{r.shopName}</b> <Tag>{r.uniqueName}</Tag>
                <div className="muted text-xs">
                  {r.regionName ?? '—'} · {r.areaName ?? '—'}
                </div>
              </span>
            ),
          },
          { title: 'Games', dataIndex: 'game', render: gameLabel },
        ]
      : view === 'draw'
        ? [
            {
              title: 'Draw',
              render: (_: unknown, r: SummaryRow) => (
                <span>
                  {r.lottery ?? gameLabel(r.game)}{' '}
                  <span className="muted">{r.history ? '(old shop system)' : `#${r.drawId}`}</span>
                </span>
              ),
            },
            { title: 'Game', dataIndex: 'game', render: gameLabel },
            { title: 'Date', className: 'nowrap', dataIndex: 'drawDate', render: (v: string) => date(v) },
            { title: 'Time', className: 'nowrap', dataIndex: 'drawTime', render: (v: string) => time(v) },
            {
              title: 'Result',
              dataIndex: 'declared',
              render: (d: boolean) =>
                d ? (
                  <Tag color="success" icon={<CheckCircleFilled />}>
                    Declared
                  </Tag>
                ) : (
                  <Tag icon={<ClockCircleOutlined />}>Waiting</Tag>
                ),
            },
          ]
        : view === 'area'
          ? [
              {
                title: 'Area',
                dataIndex: 'areaName',
                render: (v: string | null) => v ?? <span className="muted">No area</span>,
              },
              { title: 'Region', dataIndex: 'regionName', render: (v: string | null) => v ?? '—' },
              { title: 'Games', dataIndex: 'game', render: gameLabel },
            ]
          : view === 'region'
            ? [
                {
                  title: 'Region',
                  dataIndex: 'regionName',
                  render: (v: string | null) => v ?? <span className="muted">No region</span>,
                },
                { title: 'Games', dataIndex: 'game', render: gameLabel },
              ]
            : view === 'game'
              ? gameColumns
              : [{ title: 'Draw date', className: 'nowrap', dataIndex: 'drawDate', render: (v: string) => date(v) }];
  /** The game-wise split of one row (PHP Shop Accounts / Game Report), with the row's own filter. */
  const splitOf = (r: SummaryRow) =>
    view === 'shop'
      ? { shopId: r.shopId }
      : view === 'area'
        ? r.areaId
          ? { areaId: r.areaId }
          : null
        : view === 'region'
          ? r.regionId
            ? { regionId: r.regionId }
            : null
          : view === 'draw'
            ? r.history
              ? { historyDrawId: r.historyDrawId, game: r.game }
              : { drawId: r.drawId ?? undefined, game: r.game }
            : view === 'day'
              ? { from: r.drawDate, to: r.drawDate }
              : null;

  return (
    <>
      <PageHeader description="Tickets shops sold to players at the counter, what they paid their winners, and the balance each shop owes the company (sales − winnings). Digits and Kubera are both counted." />
      <Card className="panel-card" variant="borderless">
        <Space wrap style={{ marginBottom: 16 }}>
          <Segmented<View>
            value={view}
            onChange={(v) => {
              setView(v);
              setPage(1);
            }}
            options={[
              { value: 'shop', label: 'Per shop' },
              { value: 'area', label: 'Per area' },
              { value: 'region', label: 'Per region' },
              { value: 'draw', label: 'Per draw' },
              { value: 'day', label: 'Per day' },
              { value: 'game', label: 'Game-wise' },
              { value: 'tickets', label: 'Tickets' },
              { value: 'bills', label: 'Bills' },
            ]}
          />
          <Segmented
            value={view === 'tickets' ? lineGame : game}
            onChange={(v) => {
              setGame(v as typeof game);
              setSubCategoryId(undefined);
              setPage(1);
            }}
            options={[
              ...(view === 'tickets' ? [] : [{ value: 'all', label: 'All games' }]),
              { value: 'digits', label: 'Digits' },
              { value: 'kubera', label: 'Kubera' },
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
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="All shops"
            style={{ width: 200 }}
            value={shopId}
            onChange={(v) => {
              setShopId(v);
              setPage(1);
            }}
            options={(shops.data?.data ?? []).map((s) => ({ value: s.id, label: `${s.shopName} (${s.uniqueName})` }))}
          />
          <Select
            allowClear
            placeholder="All regions"
            style={{ width: 160 }}
            value={regionId}
            onChange={(v) => {
              setRegionId(v);
              setPage(1);
            }}
            options={(regions.data?.data ?? []).map((r) => ({ value: r.id, label: r.name }))}
          />
          {view !== 'bills' ? (
            <Select
              allowClear
              placeholder="All lotteries"
              aria-label="Lottery"
              style={{ width: 170 }}
              value={subCategoryId}
              onChange={(v) => {
                setSubCategoryId(v);
                setPage(1);
              }}
              options={lotteries.map((b) => ({ value: b.id, label: b.name }))}
            />
          ) : null}
          {isSummary ? (
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="All agents"
              style={{ width: 180 }}
              value={agentId}
              onChange={(v) => {
                setAgentId(v);
                setPage(1);
              }}
              options={(agents.data?.data ?? []).map((agent) => ({ value: agent.id, label: agent.name }))}
            />
          ) : null}
          <Button
            icon={<DownloadOutlined />}
            onClick={() =>
              download(path, { ...csvQuery, format: 'csv' } as never, `shop-${view}.csv`).catch((e: unknown) =>
                message.error(messageOf(e)),
              )
            }
          >
            Download CSV
          </Button>
        </Space>
        {active.error ? <ErrorAlert error={active.error} /> : null}

        {isSummary ? (
          <>
            <div className="result-stats" style={{ marginBottom: 16 }}>
              <div>
                <span>Bills</span>
                <b>{t ? count(t.bills) : '—'}</b>
              </div>
              <div>
                <span>Tickets sold</span>
                <b>{t ? count(t.tickets) : '—'}</b>
              </div>
              <div>
                <span>Sales</span>
                <b>{t ? money(t.sales) : '—'}</b>
              </div>
              <div>
                <span>Winnings paid</span>
                <b>{t ? money(t.winnings) : '—'}</b>
              </div>
              <div>
                <span>Balance owed</span>
                <b>{t ? money(t.balance) : '—'}</b>
              </div>
            </div>
            <Table<SummaryRow>
              rowKey={(r) =>
                `${r.game}-${r.shopId ?? ''}-${r.areaId ?? ''}-${r.regionId ?? ''}-${r.gameType ?? ''}-${r.typeId ?? ''}-${r.oldSystem ? 'o' : ''}-${r.drawId ?? (r.historyDrawId ? `h${r.historyDrawId}` : '')}-${r.drawDate ?? ''}`
              }
              expandable={
                view === 'game'
                  ? undefined
                  : {
                      rowExpandable: (r) => splitOf(r) !== null,
                      expandedRowRender: (r) => (
                        <GameSplit query={{ ...filter, game, group: 'game' as Group, ...splitOf(r) }} />
                      ),
                    }
              }
              size="middle"
              loading={summary.isFetching}
              dataSource={summary.data?.data.rows ?? []}
              scroll={{ x: 'max-content' }}
              pagination={clientPaging}
              locale={{ emptyText: 'No shop sales in this period' }}
              columns={[...firstColumns, ...figures] as never}
            />
          </>
        ) : view === 'tickets' ? (
          <Table<TicketLine>
            rowKey="id"
            size="middle"
            loading={tickets.isFetching}
            excel={{ source: { path: '/admin/shop-reports/tickets', query: { ...filter, game: lineGame } } }}
            dataSource={tickets.data?.data ?? []}
            scroll={{ x: 'max-content' }}
            pagination={paging((tickets.data?.meta?.total as number | undefined) ?? 0)}
            locale={{ emptyText: 'No shop tickets in this period' }}
            columns={[
              { title: 'Bill', dataIndex: 'billNo', className: 'tabular' },
              { title: 'Shop', dataIndex: 'shopName' },
              {
                title: 'Draw',
                render: (_, r) => (
                  <span>
                    {r.lottery ?? '—'}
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
                    <span className="mono-number">{r.number}</span>{' '}
                    <Tag>
                      {r.gameType} · {r.position}
                    </Tag>
                  </span>
                ),
              },
              { title: 'Count', dataIndex: 'count', align: 'right', render: count },
              { title: 'Amount', dataIndex: 'amount', align: 'right', render: money },
              { title: 'Winnings', dataIndex: 'winnings', align: 'right', render: money },
              {
                title: 'Result',
                dataIndex: 'result',
                render: (r: Result) => (
                  <Tag color={RESULT_VIEW[r].color} icon={RESULT_VIEW[r].icon}>
                    {RESULT_VIEW[r].label}
                  </Tag>
                ),
              },
              { title: 'Sold at', className: 'nowrap', dataIndex: 'soldAt', render: (v: string) => dateTime(v) },
            ]}
          />
        ) : (
          <Table<Bill>
            rowKey="id"
            size="middle"
            loading={bills.isFetching}
            excel={{
              source: {
                path: '/admin/shop-reports/bills',
                query: { ...filter, game: game === 'all' ? undefined : game },
              },
            }}
            dataSource={bills.data?.data ?? []}
            scroll={{ x: 'max-content' }}
            pagination={paging((bills.data?.meta?.total as number | undefined) ?? 0)}
            locale={{ emptyText: 'No bills in this period' }}
            columns={[
              { title: 'Bill', dataIndex: 'billNo', className: 'tabular' },
              { title: 'Shop', dataIndex: 'shopName' },
              { title: 'Game', dataIndex: 'game', render: gameLabel },
              {
                title: 'Status',
                dataIndex: 'status',
                render: (s: Bill['status']) =>
                  s === 'sold' ? (
                    <Tag color="success" icon={<CheckCircleFilled />}>
                      Sold
                    </Tag>
                  ) : (
                    <Tag icon={<ClockCircleOutlined />}>Number taken, not sold</Tag>
                  ),
              },
              { title: 'Tickets', dataIndex: 'tickets', align: 'right', render: count },
              { title: 'Total', dataIndex: 'total', align: 'right', render: money },
              {
                title: 'Sold at',
                className: 'nowrap',
                dataIndex: 'soldAt',
                render: (v: string | null) => (v ? dateTime(v) : '—'),
              },
            ]}
          />
        )}
      </Card>
    </>
  );
}

const tierLabel = (r: SummaryRow) =>
  r.oldSystem ? (
    <span className="muted">Old shop system (tier not recorded)</span>
  ) : (
    (r.typeName ?? <span className="muted">—</span>)
  );

const gameColumns = [
  { title: 'Game', dataIndex: 'gameType', render: (v: string) => <b>{v === 'KUBERA' ? 'Kubera' : v}</b> },
  { title: 'Tier', render: (_: unknown, r: SummaryRow) => tierLabel(r) },
];

/** Game type / 3D-4D tier split of one shop, area, region, draw or day (PHP Shop Accounts, Game Report). */
function GameSplit({ query }: { query: Record<string, unknown> }) {
  const split = useApi<Summary>('/admin/shop-reports/summary', query as never);
  if (split.error) return <ErrorAlert error={split.error} />;
  return (
    <Table<SummaryRow>
      size="small"
      loading={split.isFetching}
      dataSource={split.data?.data.rows ?? []}
      rowKey={(r) => `${r.gameType}-${r.typeId ?? ''}-${r.oldSystem ? 'o' : ''}`}
      pagination={false}
      locale={{ emptyText: 'No tickets' }}
      columns={[
        ...gameColumns,
        { title: 'Tickets', dataIndex: 'tickets', align: 'right' as const, render: count },
        { title: 'Sales', dataIndex: 'sales', align: 'right' as const, render: money },
        { title: 'Winnings paid', dataIndex: 'winnings', align: 'right' as const, render: money },
        { title: 'Balance', dataIndex: 'balance', align: 'right' as const, render: money },
      ]}
    />
  );
}
