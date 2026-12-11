import { EditOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Form, InputNumber, Tooltip } from 'antd';
import { useMemo, useState } from 'react';
import { put, useApi, useApiMutation } from '../../api/hooks';
import { FormModal, PageHeader } from '../../components/common';
import { ErrorAlert } from '../../components/ErrorAlert';
import { Table } from '../../components/ExcelTable';
import { count } from '../../lib/format';

/**
 * Ticket limit per number (owner 2026-12-11, client: "any number, we can take only 1000; from the
 * 1001st, don't accept it"). The most tickets one number may sell in one draw, per lottery and game:
 * per position (1D A-5 and B-5 apart), the 3D / 4D types together, customer and shop tickets
 * together. Empty = no limit. The server checks it only when NUMBER_LIMIT_MODE=enforce.
 */

const GAMES = ['1D', '2D', '3D', '4D'] as const;
type Game = (typeof GAMES)[number];

interface LimitLottery {
  subCategoryId: number;
  lottery: string;
  limits: Record<Game, number | null>;
}
interface NumberLimits {
  mode: 'off' | 'enforce';
  lotteries: LimitLottery[];
}
interface Editing {
  lottery: LimitLottery;
  game: Game;
}

export function TicketLimitsPage() {
  const data = useApi<NumberLimits>('/admin/number-limits');
  const [editing, setEditing] = useState<Editing | null>(null);
  const save = useApiMutation(
    (v: { subCategoryId: number; game: Game; maxTickets: number | null }) => put('/admin/number-limits', v),
    {
      refresh: ['/admin/number-limits'],
      done: (r) =>
        (r.data as { maxTickets: number | null }).maxTickets === null ? 'Limit removed' : 'Ticket limit saved',
      quiet: true,
    },
  );
  const result = data.data?.data;
  // a stable object: the dialog resets its form when this changes
  const initialValues = useMemo(
    () => (editing ? { maxTickets: editing.lottery.limits[editing.game] } : undefined),
    [editing],
  );

  return (
    <>
      <PageHeader description="The most tickets one number may sell in one draw. Each position counts on its own (1D A-5 and B-5 apart); the 3D / 4D game types share one limit; customer and shop tickets count together. A purchase that would go past the limit is refused and the buyer sees how many tickets are left. Empty = no limit." />
      {data.error ? <ErrorAlert error={data.error} /> : null}
      {result ? (
        <Alert
          style={{ marginBottom: 16 }}
          type={result.mode === 'enforce' ? 'success' : 'warning'}
          showIcon
          message={
            result.mode === 'enforce'
              ? 'Switched on: tickets past a number’s limit are refused.'
              : 'Not switched on yet: the limits are saved, but no ticket is refused until it is switched on on the server.'
          }
        />
      ) : null}
      <Card className="panel-card" variant="borderless">
        <Table<LimitLottery>
          rowKey="subCategoryId"
          loading={data.isLoading}
          dataSource={result?.lotteries ?? []}
          pagination={false}
          locale={{ emptyText: 'No digit lotteries' }}
          columns={[
            { title: 'Lottery', dataIndex: 'lottery' },
            ...GAMES.map((game) => ({
              title: `${game} · tickets per number`,
              key: game,
              align: 'right' as const,
              render: (_: unknown, row: LimitLottery) => {
                const limit = row.limits[game];
                return (
                  <span className="nowrap">
                    {limit === null ? <span className="muted">No limit</span> : count(limit)}{' '}
                    <Tooltip title={`Change the ${game} limit of ${row.lottery}`}>
                      <Button
                        type="text"
                        size="small"
                        icon={<EditOutlined />}
                        aria-label={`Change ${row.lottery} ${game} limit`}
                        onClick={() => setEditing({ lottery: row, game })}
                      />
                    </Tooltip>
                  </span>
                );
              },
            })),
          ]}
        />
      </Card>
      <FormModal<{ maxTickets?: number | null }>
        open={editing !== null}
        title={editing ? `${editing.lottery.lottery} · ${editing.game} limit` : ''}
        okText="Save limit"
        initialValues={initialValues}
        onClose={() => setEditing(null)}
        onSubmit={(v) =>
          save.mutateAsync({
            subCategoryId: editing!.lottery.subCategoryId,
            game: editing!.game,
            maxTickets: v.maxTickets ?? null,
          })
        }
      >
        {() => (
          <Form.Item
            name="maxTickets"
            label="Most tickets one number may sell in a draw"
            extra="Leave empty for no limit."
          >
            <InputNumber min={1} max={1000000} precision={0} style={{ width: 200 }} placeholder="No limit" />
          </Form.Item>
        )}
      </FormModal>
    </>
  );
}
