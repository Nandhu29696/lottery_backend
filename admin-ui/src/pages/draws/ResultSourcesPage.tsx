import { EditOutlined, GlobalOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Form, Input, Segmented, Switch, Tag } from 'antd';
import { Table } from '../../components/ExcelTable';
import { useState } from 'react';
import { put, useApi, useApiMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { FormModal, PageHeader } from '../../components/common';
import { ErrorAlert } from '../../components/ErrorAlert';
import { dateTime } from '../../lib/format';
import { clientPaging } from '../../components/paging';

/*
 * Plan P3 / R5 (decision D6): where each lottery's result comes from. Official:
 * the state lottery's published draw, recorded with every declaration. Random: a
 * house game whose number the server draws once and records before declaring.
 */

interface SourceRow {
  kind: 'digits' | 'kubera';
  subCategoryId: number;
  lottery: string;
  source: 'official' | 'random';
  officialName: string | null;
  officialUrl: string | null;
  isDefault: boolean;
  updatedAt: string | null;
  /** owner 2026-12-14: the worker declares the drawn number after sales close and the draw time */
  autoDeclare: boolean;
}
type SourceForm = { source: 'official' | 'random'; officialName?: string; officialUrl?: string; autoDeclare?: boolean };

const SOURCE_VIEW = {
  official: { label: 'Official draw', icon: <GlobalOutlined />, color: 'blue' },
  random: { label: 'Server random draw', icon: <SafetyCertificateOutlined />, color: 'purple' },
} as const;

export function ResultSourcesPage() {
  const { identity } = useAuth();
  const canEdit = can(identity, ['catalogue.manage']);
  const sources = useApi<SourceRow[]>('/admin/result-sources');
  const [editing, setEditing] = useState<SourceRow | null>(null);
  const save = useApiMutation(
    (v: SourceForm) =>
      put(`/admin/result-sources/${editing!.kind}/${editing!.subCategoryId}`, {
        source: v.source,
        officialName: v.source === 'official' ? v.officialName?.trim() || null : null,
        officialUrl: v.source === 'official' ? v.officialUrl?.trim() || null : null,
        autoDeclare: v.source === 'random' ? Boolean(v.autoDeclare) : false,
      }),
    { refresh: ['/admin/result-sources'], done: 'Result source saved', quiet: true },
  );

  return (
    <>
      <PageHeader description="Where each lottery's result comes from. Official: the number of the published state lottery draw, with its reference recorded at every declaration. Random: a house game — the server draws the number once and records it; only that number can be declared." />
      <Card className="panel-card" variant="borderless">
        {sources.error ? <ErrorAlert error={sources.error} /> : null}
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title="Results never depend on the tickets sold. The payout preview is information only — it cannot change the number."
        />
        <Table<SourceRow>
          rowKey={(r) => `${r.kind}-${r.subCategoryId}`}
          size="middle"
          loading={sources.isLoading}
          dataSource={sources.data?.data ?? []}
          pagination={clientPaging}
          columns={[
            { title: 'Lottery', dataIndex: 'lottery' },
            { title: 'Game', dataIndex: 'kind', render: (k: string) => (k === 'digits' ? 'Digit games' : 'Kubera') },
            {
              title: 'Result source',
              render: (_, r) => (
                <Tag color={SOURCE_VIEW[r.source].color} icon={SOURCE_VIEW[r.source].icon}>
                  {SOURCE_VIEW[r.source].label}
                  {r.isDefault ? ' · default' : ''}
                </Tag>
              ),
            },
            {
              title: 'Official draw',
              render: (_, r) =>
                r.source === 'official' ? (
                  <span>
                    {r.officialName ?? <span className="muted">not named</span>}
                    {r.officialUrl ? (
                      <>
                        {' · '}
                        <a href={r.officialUrl} target="_blank" rel="noreferrer noopener">
                          results page
                        </a>
                      </>
                    ) : null}
                  </span>
                ) : (
                  <span className="muted">—</span>
                ),
            },
            {
              title: 'Declared by',
              render: (_, r) =>
                r.source === 'official' ? (
                  <span className="muted">Staff, with the official reference</span>
                ) : r.autoDeclare ? (
                  <Tag color="green">Automatically after sales close</Tag>
                ) : (
                  <span>Staff</span>
                ),
            },
            {
              title: 'Changed',
              className: 'nowrap',
              dataIndex: 'updatedAt',
              render: (v: string | null) => (v ? dateTime(v) : '—'),
            },
            ...(canEdit
              ? [
                  {
                    title: '',
                    className: 'nowrap',
                    align: 'right' as const,
                    render: (_: unknown, r: SourceRow) => (
                      <Button icon={<EditOutlined />} onClick={() => setEditing(r)}>
                        Change
                      </Button>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </Card>
      <FormModal<SourceForm>
        open={editing !== null}
        title={editing ? `Result source · ${editing.lottery}` : ''}
        initialValues={
          editing
            ? {
                source: editing.source,
                officialName: editing.officialName ?? undefined,
                officialUrl: editing.officialUrl ?? undefined,
                autoDeclare: editing.autoDeclare,
              }
            : undefined
        }
        onClose={() => setEditing(null)}
        onSubmit={(v) => save.mutateAsync(v)}
      >
        {(form) => (
          <>
            <Form.Item name="source" label="Result comes from" rules={[{ required: true }]}>
              <Segmented
                options={[
                  { label: 'Official draw', value: 'official' },
                  { label: 'Server random draw', value: 'random' },
                ]}
              />
            </Form.Item>
            <Form.Item noStyle shouldUpdate>
              {() =>
                form.getFieldValue('source') === 'official' ? (
                  <>
                    <Form.Item name="officialName" label="Official lottery" rules={[{ max: 100 }]}>
                      <Input placeholder="e.g. Kerala State Lottery" />
                    </Form.Item>
                    <Form.Item
                      name="officialUrl"
                      label="Where the results are published"
                      rules={[{ type: 'url', message: 'A web address, e.g. https://…' }]}
                    >
                      <Input placeholder="https://…" />
                    </Form.Item>
                  </>
                ) : (
                  <>
                    <Alert
                      type="warning"
                      showIcon
                      style={{ marginBottom: 16 }}
                      title="Only for house games: the server draws every result of this lottery, once per draw."
                    />
                    <Form.Item
                      name="autoDeclare"
                      label="Declare automatically"
                      valuePropName="checked"
                      extra="Once sales have closed and the draw time has passed, the server draws the number and declares it, with the same checks and payouts as a staff declaration. Only draws of today and yesterday are declared. Each declaration is in the audit log."
                    >
                      <Switch checkedChildren="On" unCheckedChildren="Off" />
                    </Form.Item>
                  </>
                )
              }
            </Form.Item>
          </>
        )}
      </FormModal>
    </>
  );
}
