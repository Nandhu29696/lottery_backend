import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { Button, Card, Form, Input, Segmented, Select, Space, Tooltip } from 'antd';
import { Table } from '../../components/ExcelTable';
import { useState } from 'react';
import { del, patch, post, useApiMutation } from '../../api/hooks';
import { useConfirm } from '../../components/useConfirm';
import { FormModal, PageHeader, useBrands, type Category } from '../../components/common';
import { clientPaging } from '../../components/paging';

const KIND_LABEL: Record<Category['kind'], string> = {
  digits: 'Digit games',
  kubera: 'Kubera',
  state: 'State lottery',
};

/** Lottery brands (PHP "Add New Brand"): Kerala, Dear, Kubera Win Win … per game kind. */
export function BrandsPage() {
  const [kind, setKind] = useState<Category['kind']>('digits');
  const [editing, setEditing] = useState<Category | 'new' | null>(null);
  const brands = useBrands(kind);
  const confirm = useConfirm();
  const refresh = ['/admin/categories', '/admin/game-types', '/admin/price-tables'];
  const create = useApiMutation((v: { kind: string; name: string }) => post('/admin/categories', v), {
    refresh,
    done: 'Brand added',
    quiet: true,
  });
  const rename = useApiMutation(
    (v: { id: number; name: string }) => patch(`/admin/categories/${v.id}`, { name: v.name }),
    {
      refresh,
      done: 'Brand renamed',
      quiet: true,
    },
  );
  const remove = useApiMutation((id: number) => del(`/admin/categories/${id}`), { refresh, quiet: true });

  return (
    <>
      <PageHeader
        description="The lottery brands customers choose from. A brand in use by games, draws or prices cannot be deleted."
        actions={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing('new')}>
            New brand
          </Button>
        }
      />
      <Card className="panel-card" variant="borderless">
        <Segmented
          value={kind}
          onChange={(v) => setKind(v as Category['kind'])}
          options={(['digits', 'kubera', 'state'] as const).map((k) => ({ value: k, label: KIND_LABEL[k] }))}
          style={{ marginBottom: 16 }}
        />
        <Table<Category>
          rowKey="id"
          loading={brands.isLoading}
          dataSource={brands.data?.data ?? []}
          pagination={clientPaging}
          locale={{ emptyText: `No ${KIND_LABEL[kind].toLowerCase()} brands yet` }}
          columns={[
            { title: 'Brand', dataIndex: 'name' },
            { title: 'Id', dataIndex: 'id', width: 90, className: 'muted' },
            {
              title: '',
              className: 'nowrap',
              width: 110,
              align: 'right',
              render: (_, row) => (
                <Space>
                  <Tooltip title="Rename">
                    <Button
                      type="text"
                      icon={<EditOutlined />}
                      onClick={() => setEditing(row)}
                      aria-label={`Rename ${row.name}`}
                    />
                  </Tooltip>
                  <Tooltip title="Delete">
                    <Button
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      aria-label={`Delete ${row.name}`}
                      onClick={() =>
                        confirm({
                          title: `Delete “${row.name}”?`,
                          content: 'Only brands without games, draws, prices or tickets can be deleted.',
                          okText: 'Delete',
                          danger: true,
                          done: 'Brand deleted',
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

      <FormModal<{ kind: Category['kind']; name: string }>
        open={editing !== null}
        title={editing === 'new' ? 'New brand' : 'Rename brand'}
        initialValues={editing === 'new' ? { kind } : editing ? { kind: editing.kind, name: editing.name } : undefined}
        onClose={() => setEditing(null)}
        onSubmit={(v) =>
          editing === 'new' ? create.mutateAsync(v) : rename.mutateAsync({ id: (editing as Category).id, name: v.name })
        }
      >
        {() => (
          <>
            <Form.Item name="kind" label="Game" rules={[{ required: true }]}>
              <Select
                disabled={editing !== 'new'}
                options={(['digits', 'kubera', 'state'] as const).map((k) => ({ value: k, label: KIND_LABEL[k] }))}
              />
            </Form.Item>
            <Form.Item name="name" label="Brand name" rules={[{ required: true, whitespace: true, max: 100 }]}>
              <Input placeholder="e.g. Kerala lottery" autoFocus />
            </Form.Item>
          </>
        )}
      </FormModal>
    </>
  );
}
