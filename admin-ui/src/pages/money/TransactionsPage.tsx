import { Card, DatePicker, InputNumber, Select, Space, Tag } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useState } from 'react';
import { fromDate, PageHeader } from '../../components/common';
import { DataTable } from '../../components/DataTable';
import { dateTime, money } from '../../lib/format';

interface Transaction {
  id: number;
  transactionId: string;
  userId: number;
  customerName: string | null;
  customerMobile: string | null;
  type: string;
  amount: string;
  status: 'Completed' | 'Pending' | 'Failed';
  date: string;
}

const STATUS_COLOR: Record<Transaction['status'], string> = { Completed: 'success', Pending: 'gold', Failed: 'error' };

/**
 * Every wallet transaction (PHP User Management → Transactions).
 * `agent`: only the signed-in agent's own customers (`/agent/transactions`).
 */
export function TransactionsPage({ agent = false }: { agent?: boolean }) {
  const [range, setRange] = useState<[Dayjs, Dayjs] | null>([dayjs().subtract(29, 'day'), dayjs()]);
  const [type, setType] = useState<string | undefined>();
  const [status, setStatus] = useState<Transaction['status'] | undefined>();
  const [userId, setUserId] = useState<number | null>(null);

  return (
    <>
      <PageHeader
        description={
          agent
            ? 'Ticket purchases, withdrawals and other wallet movements of my customers, newest first.'
            : 'Ticket purchases, withdrawals and other wallet movements of all customers, newest first.'
        }
      />
      <Card className="panel-card" variant="borderless">
        <Space wrap style={{ marginBottom: 16 }}>
          <DatePicker.RangePicker
            value={range}
            format="DD-MM-YYYY"
            onChange={(v) => setRange(v && v[0] && v[1] ? [v[0], v[1]] : null)}
            presets={[
              { label: 'Today', value: [dayjs(), dayjs()] },
              { label: 'Last 7 days', value: [dayjs().subtract(6, 'day'), dayjs()] },
              { label: 'Last 30 days', value: [dayjs().subtract(29, 'day'), dayjs()] },
              { label: 'Last 90 days', value: [dayjs().subtract(89, 'day'), dayjs()] },
            ]}
          />
          <Select
            allowClear
            placeholder="Any type"
            value={type}
            onChange={setType}
            style={{ width: 180 }}
            options={['Ticket Purchase', 'Withdrawal', 'Deposit', 'Winning'].map((t) => ({ value: t, label: t }))}
          />
          <Select
            allowClear
            placeholder="Any status"
            value={status}
            onChange={setStatus}
            style={{ width: 150 }}
            options={(['Completed', 'Pending', 'Failed'] as const).map((s) => ({ value: s, label: s }))}
          />
          <InputNumber<number>
            placeholder="Customer id"
            min={1}
            value={userId}
            onChange={(v) => setUserId(v)}
            style={{ width: 150 }}
          />
        </Space>
        <DataTable<Transaction>
          path={agent ? '/agent/transactions' : '/admin/transactions'}
          rowKey="id"
          query={{
            from: range ? fromDate(range[0]) : undefined,
            to: range ? fromDate(range[1]) : undefined,
            type,
            status,
            userId: userId ?? undefined,
          }}
          emptyText="No transactions match these filters. Try a longer period."
          columns={[
            { title: 'Date', className: 'nowrap', dataIndex: 'date', render: dateTime },
            {
              title: 'Reference',
              dataIndex: 'transactionId',
              render: (r: string) => (
                <span className="mono-number" style={{ fontWeight: 500 }}>
                  {r}
                </span>
              ),
            },
            {
              title: 'Customer',
              render: (_, t) => (
                <span>
                  {t.customerName ?? '—'} <span className="muted">#{t.userId}</span>
                </span>
              ),
            },
            { title: 'Mobile', dataIndex: 'customerMobile', render: (m: string | null) => m ?? '—' },
            { title: 'Type', dataIndex: 'type' },
            {
              title: 'Amount',
              dataIndex: 'amount',
              align: 'right',
              render: (v: string) => <b className="tabular">{money(v)}</b>,
            },
            {
              title: 'Status',
              dataIndex: 'status',
              render: (s: Transaction['status']) => <Tag color={STATUS_COLOR[s]}>{s}</Tag>,
            },
          ]}
        />
      </Card>
    </>
  );
}
