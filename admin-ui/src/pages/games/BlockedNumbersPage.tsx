import { PlusOutlined, UnlockOutlined } from '@ant-design/icons';
import { Button, Card, Checkbox, Form, Input, InputNumber, Radio, Space, Tag, type FormInstance } from 'antd';
import { useMemo, useState } from 'react';
import { post, useApi, useApiMutation } from '../../api/hooks';
import { BrandSelect, FormModal, PageHeader } from '../../components/common';
import { useConfirm } from '../../components/useConfirm';
import { ErrorAlert } from '../../components/ErrorAlert';
import { Table } from '../../components/ExcelTable';
import { count } from '../../lib/format';
import { parseNumbers } from '../../lib/numberList';

/**
 * Blocked numbers (owner 2027-01-01): numbers nobody can buy, or that close for a draw once a
 * number of people bought them. Per digit lottery and board; stays until staff unblock it.
 */

const BOARDS = { '1D': ['A', 'B', 'C'], '2D': ['AB', 'BC', 'AC'], '3D': ['ABC'], '4D': ['ABCD'] } as const;
type Game = keyof typeof BOARDS;

interface Rule {
  id: number;
  subCategoryId: number;
  lottery: string;
  game: Game;
  position: string;
  number: string;
  maxBuyers: number | null;
}
interface Values {
  subCategoryId: number;
  game: Game;
  positions: string[];
  numbers: string;
  kind: 'block' | 'people';
  maxBuyers?: number | null;
}

export function BlockedNumbersPage() {
  const data = useApi<Rule[]>('/admin/number-rules');
  const confirm = useConfirm();
  const [lottery, setLottery] = useState(0);
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState<number[]>([]);
  const save = useApiMutation(
    (v: { subCategoryId: number; positions: string[]; numbers: string[]; maxBuyers: number | null }) =>
      post('/admin/number-rules', v),
    { refresh: ['/admin/number-rules'], done: 'Numbers saved', quiet: true },
  );
  const remove = useApiMutation((ids: number[]) => post('/admin/number-rules/remove', { ids }), {
    refresh: ['/admin/number-rules'],
  });
  const rows = useMemo(
    () => (data.data?.data ?? []).filter((r) => !lottery || r.subCategoryId === lottery),
    [data.data, lottery],
  );
  // only rows on screen can be unblocked together
  const selected = chosen.filter((id) => rows.some((r) => r.id === id));
  const unblock = (ids: number[], title: string) =>
    confirm({
      title,
      content: 'It can be bought again at once.',
      okText: 'Unblock',
      done: 'Unblocked',
      action: async () => {
        await remove.mutateAsync(ids);
        setChosen([]);
      },
    });
  const initialValues = useMemo<Partial<Values>>(
    () => ({ subCategoryId: lottery || undefined, game: '4D', positions: ['ABCD'], kind: 'block' }),
    [lottery],
  );

  return (
    <>
      <PageHeader
        description="Numbers that customers, agents and shops cannot buy. A number can be blocked for everyone, or closed for a draw after a set number of people bought it. It stays until you unblock it. Tickets already sold stay valid."
        actions={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setAdding(true)}>
            Block numbers
          </Button>
        }
      />
      {data.error ? <ErrorAlert error={data.error} /> : null}
      <Card className="panel-card" variant="borderless">
        <Space wrap style={{ marginBottom: 12 }}>
          <BrandSelect kind="digits" allowAll value={lottery} onChange={setLottery} style={{ width: 220 }} />
          <Button
            icon={<UnlockOutlined />}
            disabled={!selected.length}
            onClick={() => unblock(selected, `Unblock ${selected.length} number${selected.length === 1 ? '' : 's'}?`)}
          >
            Unblock selected{selected.length ? ` (${selected.length})` : ''}
          </Button>
        </Space>
        <Table<Rule>
          rowKey="id"
          loading={data.isLoading}
          dataSource={rows}
          pagination={{ pageSize: 50, hideOnSinglePage: true }}
          scroll={{ x: 'max-content' }}
          rowSelection={{ selectedRowKeys: selected, onChange: (keys) => setChosen(keys as number[]) }}
          locale={{ emptyText: 'No blocked numbers' }}
          columns={[
            { title: 'Lottery', dataIndex: 'lottery' },
            { title: 'Game', dataIndex: 'game' },
            { title: 'Board', dataIndex: 'position' },
            { title: 'Number', dataIndex: 'number', render: (v: string) => <strong>{v}</strong> },
            {
              title: 'Rule',
              dataIndex: 'maxBuyers',
              render: (v: number | null) =>
                v === null ? (
                  <Tag color="red">Blocked</Tag>
                ) : (
                  <Tag color="orange">{`Closes after ${count(v)} ${v === 1 ? 'person' : 'people'} per draw`}</Tag>
                ),
            },
            {
              title: '',
              key: 'actions',
              align: 'right',
              render: (_, r) => (
                <Button
                  size="small"
                  aria-label={`Unblock ${r.position} ${r.number}`}
                  onClick={() => unblock([r.id], `Unblock ${r.lottery} ${r.position} ${r.number}?`)}
                >
                  Unblock
                </Button>
              ),
            },
          ]}
        />
      </Card>
      <FormModal<Values>
        open={adding}
        title="Block numbers"
        okText="Save"
        initialValues={initialValues}
        onClose={() => setAdding(false)}
        onSubmit={(v) =>
          save.mutateAsync({
            subCategoryId: v.subCategoryId,
            positions: v.positions,
            numbers: parseNumbers(v.numbers),
            maxBuyers: v.kind === 'block' ? null : (v.maxBuyers ?? null),
          })
        }
      >
        {(form) => <RuleFields form={form} />}
      </FormModal>
    </>
  );
}

function RuleFields({ form }: { form: FormInstance<Values> }) {
  const game = Form.useWatch('game', form) ?? '4D';
  const kind = Form.useWatch('kind', form) ?? 'block';
  const digits = Number(game[0]);
  return (
    <>
      <Form.Item name="subCategoryId" label="Lottery" rules={[{ required: true, message: 'Choose a lottery' }]}>
        <BrandSelect kind="digits" />
      </Form.Item>
      <Form.Item name="game" label="Game">
        <Radio.Group
          optionType="button"
          options={Object.keys(BOARDS)}
          onChange={(e) => form.setFieldValue('positions', [...BOARDS[e.target.value as Game]])}
        />
      </Form.Item>
      <Form.Item name="positions" label="Boards" rules={[{ required: true, message: 'Choose at least one board' }]}>
        <Checkbox.Group options={[...BOARDS[game]]} />
      </Form.Item>
      <Form.Item
        name="numbers"
        label="Numbers"
        extra="Several numbers: separate them with a comma, a space or a new line."
        rules={[
          {
            validator: (_, value?: string) => {
              const list = parseNumbers(value);
              const wrong = list.filter((n) => !/^\d+$/.test(n) || n.length !== digits);
              if (!list.length) return Promise.reject(new Error('Enter at least one number'));
              if (wrong.length)
                return Promise.reject(
                  new Error(`${game} numbers have ${digits} digit${digits === 1 ? '' : 's'}: check ${wrong[0]}`),
                );
              return list.length > 500 ? Promise.reject(new Error('At most 500 numbers at a time')) : Promise.resolve();
            },
          },
        ]}
      >
        <Input.TextArea
          autoSize={{ minRows: 2, maxRows: 6 }}
          placeholder={{ '1D': '5, 7', '2D': '12, 34', '3D': '123, 456', '4D': '2027, 2000' }[game]}
        />
      </Form.Item>
      <Form.Item name="kind" label="Who can buy them?">
        <Radio.Group
          options={[
            { value: 'block', label: 'Nobody' },
            { value: 'people', label: 'Only the first people of each draw' },
          ]}
        />
      </Form.Item>
      {kind === 'people' ? (
        <Form.Item
          name="maxBuyers"
          label="Close after how many people?"
          extra="Each customer counts once; each shop bill counts as one person."
          rules={[{ required: true, message: 'Enter the number of people' }]}
        >
          <InputNumber min={1} max={1000000} precision={0} style={{ width: 200 }} placeholder="e.g. 10" />
        </Form.Item>
      ) : null}
    </>
  );
}
