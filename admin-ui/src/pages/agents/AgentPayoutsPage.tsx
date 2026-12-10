import { SendOutlined } from '@ant-design/icons';
import { Button, Card, DatePicker, Form, Select, Space, Typography } from 'antd';
import { Table } from '../../components/ExcelTable';
import dayjs, { type Dayjs } from 'dayjs';
import { useMemo, useState } from 'react';
import { api, newIdempotencyKey } from '../../api/client';
import { useApi, useApiMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { FormModal, fromDate, PageHeader } from '../../components/common';
import { count, date, money, time } from '../../lib/format';
import { AmountInput } from '../games/PriceTablesPage';
import { clientPaging } from '../../components/paging';

interface Agent {
  id: number;
  name: string;
  username: string;
  status: string;
  customers: number;
  totalSales: string;
  commissionBalance: string;
}
interface Payout {
  id: number;
  agentId: number;
  agentName: string;
  date: string;
  time: string;
  amount: string;
}

/** Commission owed to agents and the payouts made (PHP Agent Management → Payout History). */
export function AgentPayoutsPage() {
  const { identity } = useAuth();
  const canPay = can(identity, ['agents.payout']);
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().subtract(89, 'day'), dayjs()]);
  const [agentFilter, setAgentFilter] = useState<number | undefined>();
  const [paying, setPaying] = useState<Agent | null>(null);
  // one key per opened payout dialog: a retry of the same payment can never pay twice
  const idempotencyKey = useMemo(() => (paying ? newIdempotencyKey() : ''), [paying]);
  const agents = useApi<Agent[]>('/admin/agents');
  const payouts = useApi<{ payouts: Payout[]; total: string }>('/admin/agent-payouts', {
    from: fromDate(range[0]),
    to: fromDate(range[1]),
    agentId: agentFilter,
  });
  const pay = useApiMutation(
    (v: { agentId: number; amount: string }) =>
      api(`/admin/agents/${v.agentId}/payouts`, {
        method: 'POST',
        body: { amount: v.amount },
        headers: { 'Idempotency-Key': idempotencyKey },
      }),
    { refresh: ['/admin/agents', '/admin/agent-payouts', '/admin/dashboard'], done: 'Payout recorded', quiet: true },
  );
  const owed = (agents.data?.data ?? []).filter((a) => Number(a.commissionBalance) > 0);

  return (
    <>
      <PageHeader description="Agents earn commission on their customers’ tickets. Pay them outside the system, then record the payout here — it lowers the agent’s balance." />
      <div className="dash-grid">
        <Card
          className="panel-card"
          variant="borderless"
          title={`Commission owed · ${money(owed.reduce((s, a) => s + Number(a.commissionBalance), 0).toFixed(2))}`}
        >
          <Table<Agent>
            rowKey="id"
            size="middle"
            loading={agents.isLoading}
            dataSource={[...(agents.data?.data ?? [])].sort(
              (a, b) => Number(b.commissionBalance) - Number(a.commissionBalance),
            )}
            pagination={clientPaging}
            columns={[
              {
                title: 'Agent',
                render: (_, a) => (
                  <span>
                    {a.name} <span className="muted">@{a.username}</span>
                  </span>
                ),
              },
              { title: 'Customers', dataIndex: 'customers', align: 'right', render: (n: number) => count(n) },
              { title: 'Total sales', dataIndex: 'totalSales', align: 'right', render: money },
              {
                title: 'Owed now',
                dataIndex: 'commissionBalance',
                align: 'right',
                render: (v: string) => <b className="tabular">{money(v)}</b>,
              },
              {
                title: '',
                className: 'nowrap',
                align: 'right',
                render: (_, a) =>
                  canPay ? (
                    <Button
                      icon={<SendOutlined />}
                      disabled={!(Number(a.commissionBalance) > 0)}
                      onClick={() => setPaying(a)}
                    >
                      Pay out
                    </Button>
                  ) : null,
              },
            ]}
          />
        </Card>

        <Card
          className="panel-card"
          variant="borderless"
          title={`Payouts · ${money(payouts.data?.data.total)}`}
          extra={
            <Space wrap>
              <DatePicker.RangePicker
                value={range}
                format="DD-MM-YYYY"
                allowClear={false}
                onChange={(v) => v && v[0] && v[1] && setRange([v[0], v[1]])}
              />
              <Select
                allowClear
                placeholder="All agents"
                value={agentFilter}
                onChange={setAgentFilter}
                style={{ width: 200 }}
                options={(agents.data?.data ?? []).map((a) => ({ value: a.id, label: a.name }))}
              />
            </Space>
          }
        >
          <Table<Payout>
            rowKey="id"
            size="middle"
            loading={payouts.isLoading}
            dataSource={payouts.data?.data.payouts ?? []}
            pagination={clientPaging}
            locale={{ emptyText: 'No payouts in these dates' }}
            columns={[
              { title: 'Date', className: 'nowrap', render: (_, p) => `${date(p.date)} ${time(p.time)}` },
              { title: 'Agent', dataIndex: 'agentName' },
              {
                title: 'Paid',
                dataIndex: 'amount',
                align: 'right',
                render: (v: string) => <b className="tabular">{money(v)}</b>,
              },
            ]}
          />
        </Card>
      </div>

      <FormModal<{ amount: string }>
        open={paying !== null}
        title={paying ? `Pay out to ${paying.name}` : ''}
        okText="Record payout"
        onClose={() => setPaying(null)}
        onSubmit={(v) => pay.mutateAsync({ agentId: paying!.id, amount: v.amount })}
      >
        {() => (
          <>
            <Typography.Paragraph>
              Owed now: <b>{money(paying?.commissionBalance)}</b>
            </Typography.Paragraph>
            <Form.Item
              name="amount"
              label="Amount paid"
              rules={[
                { required: true, message: 'Enter the amount' },
                {
                  validator: (_, v: string | undefined) =>
                    !v || (Number(v) > 0 && Number(v) <= Number(paying?.commissionBalance ?? 0))
                      ? Promise.resolve()
                      : Promise.reject(new Error('More than 0 and not more than what is owed')),
                },
              ]}
            >
              <AmountInput />
            </Form.Item>
          </>
        )}
      </FormModal>
    </>
  );
}
