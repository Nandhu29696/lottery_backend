import {
  DeleteOutlined,
  EditOutlined,
  KeyOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  SafetyOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App,
  Button,
  Card,
  Checkbox,
  Col,
  DatePicker,
  Form,
  Input,
  Radio,
  Row,
  Select,
  Space,
  Switch,
  Tag,
  Typography,
  Tooltip,
} from 'antd';
import { Table } from '../../components/ExcelTable';
import dayjs, { type Dayjs } from 'dayjs';
import { useState } from 'react';
import { del, patch, post, put, useApi, useApiMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { FormModal, fromDate, PageHeader } from '../../components/common';
import { DataTable } from '../../components/DataTable';
import { useConfirm } from '../../components/useConfirm';
import { dateTime } from '../../lib/format';
import { clientPaging } from '../../components/paging';

interface RoleRef {
  id: number;
  key: string;
  name: string;
}
interface Role extends RoleRef {
  description: string | null;
  system: boolean;
  permissions: string[];
  allPermissions: boolean;
  holders: number;
}
interface Permission {
  key: string;
  group: string;
  description: string;
}
interface StaffMember {
  type: 'admin' | 'staff';
  id: number;
  username: string;
  name: string;
  mobile: string | null;
  email: string | null;
  status: 'active' | 'disabled';
  roles: RoleRef[];
  legacyRole: number | null;
  rolesFromLegacy: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
}

function useRoles() {
  return useApi<Role[]>('/admin/roles');
}

/** A password the server generated, shown once. */
function useShowPassword() {
  const { modal } = App.useApp();
  return (username: string, password?: string) => {
    if (!password) return;
    modal.success({
      title: `Password for ${username}`,
      content: (
        <div>
          <Typography.Paragraph>
            Give it to the person; it is shown only now. They must choose their own at the first sign-in.
          </Typography.Paragraph>
          <Typography.Text copyable code style={{ fontSize: 16 }}>
            {password}
          </Typography.Text>
        </div>
      ),
    });
  };
}

// ------------------------------------------------------------------ staff

export function StaffPage() {
  const { identity } = useAuth();
  const staff = useApi<StaffMember[]>('/admin/staff');
  const roles = useRoles();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const { message } = App.useApp();
  const showPassword = useShowPassword();
  const refresh = ['/admin/staff', '/admin/roles'];
  const create = useApiMutation((body: Record<string, unknown>) => post('/admin/staff', body), {
    refresh,
    done: 'Staff account created',
    quiet: true,
  });
  const update = useApiMutation(
    (v: { member: StaffMember; body: Record<string, unknown> }) =>
      v.member.type === 'admin'
        ? put(`/admin/admins/${v.member.id}/roles`, { roleIds: v.body.roleIds })
        : patch(`/admin/staff/${v.member.id}`, v.body),
    { refresh, done: 'Saved', quiet: true },
  );
  // owner 2026-12-14: an admin may type the new password or let the server generate one
  const [resetting, setResetting] = useState<StaffMember | null>(null);
  const reset = useApiMutation(
    (v: { id: number; password?: string }) =>
      post(`/admin/staff/${v.id}/reset-password`, v.password ? { password: v.password } : {}),
    { refresh, quiet: true },
  );
  const roleOptions = (roles.data?.data ?? []).map((r) => ({ value: r.id, label: r.name }));

  return (
    <>
      <PageHeader
        description="Who can use this panel and with which roles. Admin accounts (shared with the old PHP panel) can be given roles here too; staff accounts work only in this panel."
        actions={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
            New staff account
          </Button>
        }
      />
      <Card className="panel-card" variant="borderless">
        <Table<StaffMember>
          rowKey={(m) => `${m.type}-${m.id}`}
          loading={staff.isLoading}
          dataSource={staff.data?.data ?? []}
          pagination={clientPaging}
          columns={[
            {
              title: 'Account',
              render: (_, m) => (
                <span>
                  <b>{m.name}</b> <span className="muted">@{m.username}</span>
                  {identity && m.type === identity.type && m.id === identity.id ? (
                    <Tag style={{ marginInlineStart: 8 }}>You</Tag>
                  ) : null}
                </span>
              ),
            },
            {
              title: 'Kind',
              dataIndex: 'type',
              render: (t: string) => (
                <Tag color={t === 'admin' ? 'gold' : 'geekblue'}>{t === 'admin' ? 'Admin (PHP too)' : 'Staff'}</Tag>
              ),
            },
            {
              title: 'Roles',
              render: (_, m) =>
                m.rolesFromLegacy ? (
                  <span className="muted">
                    {m.legacyRole === 1 ? 'Super admin (from the old panel)' : 'Dashboard only (old panel role 2)'}
                  </span>
                ) : (
                  <Space size={[4, 4]} wrap>
                    {m.roles.map((r) => (
                      <Tag key={r.id}>{r.name}</Tag>
                    ))}
                  </Space>
                ),
            },
            {
              title: 'Status',
              render: (_, m) =>
                m.status === 'active' ? (
                  <Tag color="success">{m.mustChangePassword ? 'Active · must set password' : 'Active'}</Tag>
                ) : (
                  <Tag>Disabled</Tag>
                ),
            },
            {
              title: 'Last sign-in',
              dataIndex: 'lastLoginAt',
              className: 'nowrap',
              render: (v: string | null) => (v ? dateTime(v) : <span className="muted">—</span>),
            },
            {
              title: '',
              align: 'right',
              className: 'nowrap',
              render: (_, m) => (
                <Space wrap={false}>
                  <Button icon={<EditOutlined />} onClick={() => setEditing(m)}>
                    {m.type === 'admin' ? 'Roles' : 'Edit'}
                  </Button>
                  {m.type === 'staff' ? (
                    <Tooltip title="Set or reset password">
                      <Button
                        icon={<KeyOutlined />}
                        aria-label="Set or reset password"
                        onClick={() => setResetting(m)}
                      />
                    </Tooltip>
                  ) : null}
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <FormModal<{ username: string; name: string; mobile?: string; email?: string; roleIds: number[] }>
        open={creating}
        title="New staff account"
        okText="Create"
        onClose={() => setCreating(false)}
        onSubmit={async (v) => {
          const r = await create.mutateAsync({ ...v, mobile: v.mobile || null, email: v.email || null });
          showPassword(v.username, (r.data as { generatedPassword?: string }).generatedPassword);
          return r;
        }}
      >
        {() => (
          <>
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item
                  name="username"
                  label="Username"
                  rules={[
                    { required: true },
                    { pattern: /^[A-Za-z0-9._-]{3,50}$/, message: '3–50 letters, digits, . _ -' },
                  ]}
                >
                  <Input autoComplete="off" />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item name="name" label="Name" rules={[{ required: true, min: 2, max: 100 }]}>
                  <Input />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item name="mobile" label="Mobile" rules={[{ pattern: /^[6-9]\d{9}$/, message: '10 digits' }]}>
                  <Input />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item name="email" label="Email" rules={[{ type: 'email' }]}>
                  <Input />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item name="roleIds" label="Roles" rules={[{ required: true, message: 'Give at least one role' }]}>
              <Select mode="multiple" options={roleOptions} placeholder="e.g. Manager, Finance" />
            </Form.Item>
            <Alert type="info" showIcon title="A strong password is generated and shown once after creating." />
          </>
        )}
      </FormModal>

      <FormModal<{ name: string; mobile?: string; email?: string; active: boolean; roleIds: number[] }>
        open={editing !== null}
        title={editing?.type === 'admin' ? `Roles of ${editing.username}` : `Edit ${editing?.name ?? ''}`}
        initialValues={
          editing
            ? {
                name: editing.name,
                mobile: editing.mobile ?? undefined,
                email: editing.email ?? undefined,
                active: editing.status === 'active',
                roleIds: editing.roles.map((r) => r.id),
              }
            : undefined
        }
        onClose={() => setEditing(null)}
        onSubmit={(v) =>
          update.mutateAsync({
            member: editing!,
            body:
              editing!.type === 'admin'
                ? { roleIds: v.roleIds ?? [] }
                : {
                    name: v.name,
                    mobile: v.mobile || null,
                    email: v.email || null,
                    status: v.active ? 'active' : 'disabled',
                    roleIds: v.roleIds,
                  },
          })
        }
      >
        {() =>
          editing?.type === 'admin' ? (
            <>
              <Form.Item
                name="roleIds"
                label="Roles"
                extra="Empty = back to the old panel’s meaning (role 1 super admin, role 2 dashboard only). The admin table itself is not changed."
              >
                <Select mode="multiple" allowClear options={roleOptions} />
              </Form.Item>
              <Alert type="warning" showIcon title="At least one super admin must always remain." />
            </>
          ) : (
            <>
              <Form.Item name="name" label="Name" rules={[{ required: true, min: 2, max: 100 }]}>
                <Input />
              </Form.Item>
              <Row gutter={12}>
                <Col span={12}>
                  <Form.Item name="mobile" label="Mobile" rules={[{ pattern: /^[6-9]\d{9}$/, message: '10 digits' }]}>
                    <Input />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item name="email" label="Email" rules={[{ type: 'email' }]}>
                    <Input />
                  </Form.Item>
                </Col>
              </Row>
              <Form.Item name="roleIds" label="Roles" rules={[{ required: true, message: 'Give at least one role' }]}>
                <Select mode="multiple" options={roleOptions} />
              </Form.Item>
              <Form.Item
                name="active"
                label="Active"
                valuePropName="checked"
                extra="Disabling signs the person out at once."
              >
                <Switch />
              </Form.Item>
            </>
          )
        }
      </FormModal>

      <FormModal<{ mode: 'generate' | 'manual'; password?: string; confirm?: string }>
        open={resetting !== null}
        title={resetting ? `Password of ${resetting.name} (@${resetting.username})` : ''}
        okText="Set password"
        initialValues={{ mode: 'generate' }}
        onClose={() => setResetting(null)}
        onSubmit={async (v) => {
          const member = resetting!;
          const r = await reset.mutateAsync({ id: member.id, password: v.mode === 'manual' ? v.password : undefined });
          const generated = (r.data as { generatedPassword?: string }).generatedPassword;
          if (generated) showPassword(member.username, generated);
          else message.success(`Password set for ${member.username}`);
          return r;
        }}
      >
        {(form) => (
          <>
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 16 }}
              title="The person is signed out everywhere and must choose their own password at the next sign-in."
            />
            <Form.Item name="mode" label="New password">
              <Radio.Group
                options={[
                  { value: 'generate', label: 'Generate one (shown once)' },
                  { value: 'manual', label: 'Type it' },
                ]}
              />
            </Form.Item>
            <Form.Item noStyle shouldUpdate={(a, b) => a.mode !== b.mode}>
              {() =>
                form.getFieldValue('mode') === 'manual' ? (
                  <>
                    <Form.Item
                      name="password"
                      label="Password"
                      extra="At least 10 characters, with a letter and a digit."
                      rules={[
                        { required: true },
                        { min: 10, message: 'At least 10 characters' },
                        { max: 72, message: 'At most 72 characters' },
                        { pattern: /[A-Za-z]/, message: 'Use at least one letter' },
                        { pattern: /\d/, message: 'Use at least one digit' },
                      ]}
                    >
                      <Input.Password autoComplete="new-password" />
                    </Form.Item>
                    <Form.Item
                      name="confirm"
                      label="Type it again"
                      dependencies={['password']}
                      rules={[
                        { required: true },
                        ({ getFieldValue }) => ({
                          validator: (_, value) =>
                            !value || value === getFieldValue('password')
                              ? Promise.resolve()
                              : Promise.reject(new Error('The two passwords differ')),
                        }),
                      ]}
                    >
                      <Input.Password autoComplete="new-password" />
                    </Form.Item>
                  </>
                ) : null
              }
            </Form.Item>
          </>
        )}
      </FormModal>
    </>
  );
}

// ------------------------------------------------------------------ roles

export function RolesPage() {
  const roles = useRoles();
  const permissions = useApi<Permission[]>('/admin/permissions', undefined, { staleTime: 300_000 });
  const [editing, setEditing] = useState<Role | 'new' | null>(null);
  const confirm = useConfirm();
  const refresh = ['/admin/roles', '/admin/staff'];
  const save = useApiMutation(
    (v: { id?: number; body: Record<string, unknown> }) =>
      v.id ? patch(`/admin/roles/${v.id}`, v.body) : post('/admin/roles', v.body),
    { refresh, done: 'Role saved — applies at once', quiet: true },
  );
  const remove = useApiMutation((id: number) => del(`/admin/roles/${id}`), { refresh, quiet: true });
  const groups = new Map<string, Permission[]>();
  for (const p of permissions.data?.data ?? []) groups.set(p.group, [...(groups.get(p.group) ?? []), p]);
  const isSuper = editing !== null && editing !== 'new' && editing.key === 'super_admin';

  return (
    <>
      <PageHeader
        description="A role is a set of permissions. Everyone with the role gets the change within seconds, without signing in again."
        actions={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing('new')}>
            New role
          </Button>
        }
      />
      <div className="dash-grid upi-grid">
        {(roles.data?.data ?? []).map((r) => (
          <Card
            key={r.id}
            className="panel-card"
            variant="borderless"
            title={
              <Space>
                <SafetyOutlined />
                {r.name}
                {r.system ? <Tag>Built-in</Tag> : null}
              </Space>
            }
            extra={
              <Space>
                <Button size="small" icon={<EditOutlined />} onClick={() => setEditing(r)}>
                  Edit
                </Button>
                {!r.system ? (
                  <Tooltip title={'Delete role'}>
                    <Button
                      size="small"
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      aria-label="Delete role"
                      onClick={() =>
                        confirm({
                          title: `Delete the role “${r.name}”?`,
                          content: 'Only possible when nobody has it.',
                          okText: 'Delete',
                          danger: true,
                          done: 'Role deleted',
                          action: () => remove.mutateAsync(r.id),
                        })
                      }
                    />
                  </Tooltip>
                ) : null}
              </Space>
            }
          >
            <Typography.Paragraph type="secondary">{r.description ?? '—'}</Typography.Paragraph>
            <div className="muted" style={{ fontSize: 12 }}>
              {r.allPermissions ? 'Every permission' : `${r.permissions.length} permission(s)`} · {r.holders} account(s)
            </div>
          </Card>
        ))}
      </div>
      <FormModal<{ key?: string; name: string; description?: string; permissions: string[] }>
        open={editing !== null}
        width={760}
        title={editing === 'new' ? 'New role' : `Role: ${editing?.name ?? ''}`}
        initialValues={
          editing && editing !== 'new'
            ? { name: editing.name, description: editing.description ?? undefined, permissions: editing.permissions }
            : { permissions: [] }
        }
        onClose={() => setEditing(null)}
        onSubmit={(v) =>
          save.mutateAsync({
            id: editing && editing !== 'new' ? editing.id : undefined,
            body:
              editing === 'new'
                ? { key: v.key, name: v.name, description: v.description || null, permissions: v.permissions }
                : {
                    name: v.name,
                    description: v.description || null,
                    ...(isSuper ? {} : { permissions: v.permissions }),
                  },
          })
        }
      >
        {() => (
          <>
            <Row gutter={12}>
              {editing === 'new' ? (
                <Col span={10}>
                  <Form.Item
                    name="key"
                    label="Key"
                    rules={[{ required: true }, { pattern: /^[a-z][a-z0-9_]{2,49}$/, message: 'lower_case_letters' }]}
                  >
                    <Input placeholder="e.g. support" />
                  </Form.Item>
                </Col>
              ) : null}
              <Col span={editing === 'new' ? 14 : 24}>
                <Form.Item name="name" label="Name" rules={[{ required: true, min: 2, max: 100 }]}>
                  <Input />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item name="description" label="What it is for" rules={[{ max: 255 }]}>
              <Input />
            </Form.Item>
            {isSuper ? (
              <Alert type="info" showIcon title="The super admin always has every permission." />
            ) : (
              <Form.Item name="permissions" label="Permissions">
                <Checkbox.Group style={{ width: '100%' }}>
                  <div className="permission-groups">
                    {[...groups.entries()].map(([group, list]) => (
                      <div key={group} className="permission-group">
                        <div className="subsection-title">{group}</div>
                        {list.map((p) => (
                          <Checkbox
                            key={p.key}
                            value={p.key}
                            style={{ display: 'flex', marginInlineStart: 0, marginBottom: 6 }}
                          >
                            {p.description}
                          </Checkbox>
                        ))}
                      </div>
                    ))}
                  </div>
                </Checkbox.Group>
              </Form.Item>
            )}
          </>
        )}
      </FormModal>
    </>
  );
}

// ------------------------------------------------------------------ audit log

interface AuditRow {
  id: number;
  actor: { type: string; id: string | null };
  action: string;
  entity: { type: string; id: string | null } | null;
  before: unknown;
  after: unknown;
  requestId: string | null;
  ip?: string | null;
  createdAt: string;
}

export function AuditLogPage() {
  const [range, setRange] = useState<[Dayjs, Dayjs] | null>([dayjs().subtract(6, 'day'), dayjs()]);
  const [action, setAction] = useState<string | undefined>();
  const [actorType, setActorType] = useState<string | undefined>();
  return (
    <>
      <PageHeader description="Every change made through the API: who, what, when, and the values before and after. Finance sees money actions only." />
      <Card className="panel-card" variant="borderless">
        <Space wrap style={{ marginBottom: 16 }}>
          <DatePicker.RangePicker
            value={range}
            format="DD-MM-YYYY"
            onChange={(v) => setRange(v && v[0] && v[1] ? [v[0], v[1]] : null)}
          />
          <Select
            allowClear
            placeholder="Any action"
            value={action}
            onChange={setAction}
            style={{ width: 220 }}
            options={[
              { value: 'result.', label: 'Results' },
              { value: 'approval.', label: 'Approvals' },
              { value: 'wallet.', label: 'Deposits and withdrawals' },
              { value: 'admin.user.wallet_adjust', label: 'Wallet changes' },
              { value: 'admin.agent.payout', label: 'Agent payouts' },
              { value: 'admin.staff.', label: 'Staff accounts' },
              { value: 'admin.role.', label: 'Roles' },
              { value: 'admin.price_table.', label: 'Price tables' },
              { value: 'admin.agent.', label: 'Agents' },
            ]}
          />
          <Select
            allowClear
            placeholder="Anyone"
            value={actorType}
            onChange={setActorType}
            style={{ width: 150 }}
            options={['admin', 'staff', 'agent', 'customer', 'system'].map((t) => ({ value: t, label: t }))}
          />
        </Space>
        <DataTable<AuditRow>
          path="/admin/audit-log"
          rowKey="id"
          query={{
            from: range ? fromDate(range[0]) : undefined,
            to: range ? fromDate(range[1]) : undefined,
            action,
            actorType,
          }}
          emptyText="Nothing recorded for these filters"
          columns={[
            { title: 'When', className: 'nowrap', dataIndex: 'createdAt', render: dateTime },
            { title: 'Who', render: (_, r) => `${r.actor.type}${r.actor.id ? ` #${r.actor.id}` : ''}` },
            {
              title: 'Action',
              dataIndex: 'action',
              render: (a: string) => (
                <span className="mono-number" style={{ fontWeight: 500 }}>
                  {a}
                </span>
              ),
            },
            { title: 'On', render: (_, r) => (r.entity ? `${r.entity.type} #${r.entity.id}` : '—') },
            {
              title: 'Change',
              render: (_, r) => (
                <details>
                  <summary style={{ cursor: 'pointer' }}>Show</summary>
                  <pre className="audit-json">{JSON.stringify({ before: r.before, after: r.after }, null, 2)}</pre>
                </details>
              ),
            },
          ]}
        />
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ jobs

interface JobsData {
  mode: string;
  jobs: { name: string; description: string; time: string; graceMinutes: number }[];
  runs: {
    id: string;
    job: string;
    runKey: string;
    status: string;
    startedAt: string;
    finishedAt: string | null;
    error: string | null;
    details: unknown;
  }[];
}

export function JobsPage() {
  const jobs = useApi<JobsData>('/admin/jobs', { limit: 50 });
  const [running, setRunning] = useState(false);
  const { modal } = App.useApp();
  const run = useApiMutation(
    (v: { name: string; date?: string; mode: string }) =>
      post(`/admin/jobs/${v.name}/run`, { date: v.date, mode: v.mode }),
    {
      refresh: ['/admin/jobs'],
      quiet: true,
    },
  );
  const data = jobs.data?.data;
  return (
    <>
      <PageHeader
        description={
          <>
            Scheduled work: creating each day’s draws, resetting earnings, cleaning up. Mode now:{' '}
            <Tag color={data?.mode === 'live' ? 'success' : 'gold'}>{data?.mode ?? '…'}</Tag>
            {data?.mode === 'shadow'
              ? 'shadow = jobs only check and report; the old PHP cron still does the work.'
              : null}
          </>
        }
        actions={
          <Button type="primary" icon={<PlayCircleOutlined />} onClick={() => setRunning(true)}>
            Run a job now
          </Button>
        }
      />
      <div className="dash-grid">
        <Card className="panel-card" variant="borderless" title="Schedule (India time)">
          <Table
            size="small"
            rowKey="name"
            pagination={false}
            dataSource={data?.jobs ?? []}
            columns={[
              {
                title: 'Job',
                dataIndex: 'name',
                render: (n: string) => (
                  <span className="mono-number" style={{ fontWeight: 500 }}>
                    {n}
                  </span>
                ),
              },
              { title: 'What it does', dataIndex: 'description' },
              { title: 'Daily at', dataIndex: 'time' },
            ]}
          />
        </Card>
        <Card className="panel-card" variant="borderless" title="Recent runs">
          <Table
            size="small"
            rowKey="id"
            loading={jobs.isLoading}
            dataSource={data?.runs ?? []}
            pagination={clientPaging}
            columns={[
              { title: 'Started', className: 'nowrap', dataIndex: 'startedAt', render: dateTime },
              { title: 'Job', dataIndex: 'job' },
              {
                title: 'Status',
                dataIndex: 'status',
                render: (s: string) => (
                  <Tag color={s === 'succeeded' ? 'success' : s === 'failed' ? 'error' : 'processing'}>{s}</Tag>
                ),
              },
              {
                title: 'Note',
                dataIndex: 'error',
                render: (e: string | null) => e ?? <span className="muted">—</span>,
              },
              {
                title: 'Details',
                dataIndex: 'details',
                render: (d: unknown) => (
                  <details>
                    <summary style={{ cursor: 'pointer' }}>Show</summary>
                    <pre className="audit-json">{JSON.stringify(d, null, 2)}</pre>
                  </details>
                ),
              },
            ]}
          />
        </Card>
      </div>
      <FormModal<{ name: string; date?: Dayjs; mode: 'shadow' | 'live' }>
        open={running}
        title="Run a job now"
        okText="Run"
        initialValues={{ mode: 'shadow' }}
        onClose={() => setRunning(false)}
        onSubmit={async (v) => {
          const r = await run.mutateAsync({ name: v.name, date: v.date ? fromDate(v.date) : undefined, mode: v.mode });
          modal.info({
            title: `${v.name}: ${(r.data as { status: string }).status}`,
            width: 640,
            content: (
              <pre className="audit-json">{JSON.stringify((r.data as { details: unknown }).details, null, 2)}</pre>
            ),
          });
          return r;
        }}
      >
        {() => (
          <>
            <Form.Item name="name" label="Job" rules={[{ required: true }]}>
              <Select
                options={(data?.jobs ?? []).map((j) => ({ value: j.name, label: `${j.name} — ${j.description}` }))}
              />
            </Form.Item>
            <Form.Item name="date" label="For date" extra="Empty = the job’s normal date.">
              <DatePicker format="DD-MM-YYYY" style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="mode" label="Mode">
              <Radio.Group
                options={[
                  { value: 'shadow', label: 'Check only (changes nothing)' },
                  { value: 'live', label: 'Live (does the work)' },
                ]}
              />
            </Form.Item>
            <Alert
              type="warning"
              showIcon
              title="Live runs change data (for example create draws). Prefer “check only” first."
            />
          </>
        )}
      </FormModal>
    </>
  );
}
