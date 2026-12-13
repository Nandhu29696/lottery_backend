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
 * per position (1D A-5 and B-5 apart), customer and shop tickets together. Owner 2026-12-13: each
 * 3D / 4D tier (Diamond, Platinum, Silver…) has its own limit. Empty = no limit. The server checks it
 * only when NUMBER_LIMIT_MODE=enforce.
 */

const GAMES = ['1D', '2D', '3D', '4D'] as const;
type Game = (typeof GAMES)[number];

interface LimitTier {
  typeId: number;
  game: '3D' | '4D';
  name: string;
  maxTickets: number | null;
}
interface LimitLottery {
  subCategoryId: number;
  lottery: string;
  limits: Record<Game, number | null>;
  tiers: LimitTier[];
}
interface NumberLimits {
  mode: 'off' | 'enforce';
  lotteries: LimitLottery[];
}
interface Editing {
  lottery: LimitLottery;
  game: Game;
  tier: LimitTier | null;
}

export function TicketLimitsPage() {
  const data = useApi<NumberLimits>('/admin/number-limits');
  const [editing, setEditing] = useState<Editing | null>(null);
  const save = useApiMutation(
    (v: { subCategoryId: number; game: Game; typeId: number | null; maxTickets: number | null }) =>
      put('/admin/number-limits', v),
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
    () =>
      editing
        ? { maxTickets: editing.tier ? editing.tier.maxTickets : editing.lottery.limits[editing.game] }
        : undefined,
    [editing],
  );

  return (
    <>
      <PageHeader description="The most tickets one number may sell in one draw. Each position counts on its own (1D A-5 and B-5 apart); each 3D / 4D type (Diamond, Platinum, Silver…) has its own limit; customer and shop tickets count together. A purchase that would go past the limit is refused and the buyer sees how many tickets are left. Empty = no limit." />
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
          scroll={{ x: 'max-content' }}
          locale={{ emptyText: 'No digit lotteries' }}
          columns={[
            { title: 'Lottery', dataIndex: 'lottery' },
            ...GAMES.map((game) => ({
              title: `${game} · tickets per number`,
              key: game,
              align: 'right' as const,
              render: (_: unknown, row: LimitLottery) => {
                const tiers = row.tiers.filter((t) => t.game === game);
                // 1D / 2D, or a lottery without 3D / 4D types: one limit for the game
                if (!tiers.length)
                  return (
                    <LimitCell
                      limit={row.limits[game]}
                      label={`${row.lottery} ${game}`}
                      onEdit={() => setEditing({ lottery: row, game, tier: null })}
                    />
                  );
                return (
                  <div className="limit-tiers">
                    {tiers.map((t) => (
                      <div key={t.typeId}>
                        <span className="muted">{tierLabel(t)}</span>{' '}
                        <LimitCell
                          limit={t.maxTickets}
                          label={`${row.lottery} ${tierLabel(t)}`}
                          onEdit={() => setEditing({ lottery: row, game, tier: t })}
                        />
                      </div>
                    ))}
                  </div>
                );
              },
            })),
          ]}
        />
      </Card>
      <FormModal<{ maxTickets?: number | null }>
        open={editing !== null}
        title={
          editing ? `${editing.lottery.lottery} · ${editing.tier ? tierLabel(editing.tier) : editing.game} limit` : ''
        }
        okText="Save limit"
        initialValues={initialValues}
        onClose={() => setEditing(null)}
        onSubmit={(v) =>
          save.mutateAsync({
            subCategoryId: editing!.lottery.subCategoryId,
            game: editing!.game,
            typeId: editing!.tier?.typeId ?? null,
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

/** "3D Diamond" (a type name that does not start with its game gets it in front). */
function tierLabel(t: LimitTier) {
  return t.name.toUpperCase().startsWith(t.game) ? t.name : `${t.game} ${t.name}`;
}

function LimitCell(props: { limit: number | null; label: string; onEdit: () => void }) {
  return (
    <span className="nowrap">
      {props.limit === null ? <span className="muted">No limit</span> : count(props.limit)}{' '}
      <Tooltip title={`Change the ${props.label} limit`}>
        <Button
          type="text"
          size="small"
          icon={<EditOutlined />}
          aria-label={`Change ${props.label} limit`}
          onClick={props.onEdit}
        />
      </Tooltip>
    </span>
  );
}
