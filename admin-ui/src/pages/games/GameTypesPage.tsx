import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { Button, Card, Form, Input, Select, Space, Tag, Tooltip } from 'antd';
import { Table } from '../../components/ExcelTable';
import { useState } from 'react';
import { del, patch, post, useApi, useApiMutation } from '../../api/hooks';
import { BrandSelect, FormModal, PageHeader, useBrands } from '../../components/common';
import { useConfirm } from '../../components/useConfirm';
import { dateTime } from '../../lib/format';
import { clientPaging } from '../../components/paging';

export interface GameType {
  id: number;
  subCategoryId: number;
  gameType: '3D' | '4D';
  name: string;
  createdAt: string;
}

/** 3D / 4D game types (tiers such as Diamond, Platinum) per brand. */
export function GameTypesPage() {
  const [brand, setBrand] = useState(0);
  const [editing, setEditing] = useState<GameType | 'new' | null>(null);
  const brands = useBrands('digits');
  const brandName = new Map((brands.data?.data ?? []).map((b) => [b.id, b.name]));
  const types = useApi<GameType[]>('/admin/game-types', brand ? { subCategoryId: brand } : undefined);
  const confirm = useConfirm();
  const refresh = ['/admin/game-types', '/admin/price-tables'];
  const save = useApiMutation(
    (v: { id?: number; subCategoryId: number; gameType: string; name: string }) =>
      v.id ? patch(`/admin/game-types/${v.id}`, v) : post('/admin/game-types', v),
    { refresh, done: 'Game type saved', quiet: true },
  );
  const remove = useApiMutation((id: number) => del(`/admin/game-types/${id}`), { refresh, quiet: true });

  return (
    <>
      <PageHeader
        description="The 3D and 4D tiers players pick (each tier has its own ticket price and prizes in the price table)."
        actions={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing('new')}>
            New game type
          </Button>
        }
      />
      <Card className="panel-card" variant="borderless">
        <BrandSelect
          kind="digits"
          allowAll
          value={brand}
          onChange={setBrand}
          style={{ width: 260, marginBottom: 16 }}
        />
        <Table<GameType>
          rowKey="id"
          loading={types.isLoading}
          dataSource={types.data?.data ?? []}
          pagination={clientPaging}
          columns={[
            { title: 'Name', dataIndex: 'name' },
            {
              title: 'Game',
              dataIndex: 'gameType',
              width: 100,
              render: (g: string) => <Tag color={g === '4D' ? 'purple' : 'blue'}>{g}</Tag>,
            },
            { title: 'Brand', dataIndex: 'subCategoryId', render: (id: number) => brandName.get(id) ?? `#${id}` },
            { title: 'Created', dataIndex: 'createdAt', render: dateTime, className: 'muted nowrap' },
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
                      aria-label={`Edit ${row.name}`}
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
                          content: 'A game type used by a price table or by tickets cannot be deleted.',
                          okText: 'Delete',
                          danger: true,
                          done: 'Game type deleted',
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

      <FormModal<{ subCategoryId: number; gameType: '3D' | '4D'; name: string }>
        open={editing !== null}
        title={editing === 'new' ? 'New game type' : 'Edit game type'}
        initialValues={
          editing === 'new'
            ? { subCategoryId: brand || undefined, gameType: '3D' }
            : editing
              ? { subCategoryId: editing.subCategoryId, gameType: editing.gameType, name: editing.name }
              : undefined
        }
        onClose={() => setEditing(null)}
        onSubmit={(v) => save.mutateAsync({ ...v, id: editing && editing !== 'new' ? editing.id : undefined })}
      >
        {() => (
          <>
            <Form.Item name="subCategoryId" label="Brand" rules={[{ required: true, message: 'Choose a brand' }]}>
              <BrandSelect kind="digits" />
            </Form.Item>
            <Form.Item name="gameType" label="Game" rules={[{ required: true }]}>
              <Select
                options={[
                  { value: '3D', label: '3D' },
                  { value: '4D', label: '4D' },
                ]}
              />
            </Form.Item>
            <Form.Item name="name" label="Name" rules={[{ required: true, whitespace: true, max: 100 }]}>
              <Input placeholder="e.g. 3D Diamond" />
            </Form.Item>
          </>
        )}
      </FormModal>
    </>
  );
}
