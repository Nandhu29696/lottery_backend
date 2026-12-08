import { Card, DatePicker, Segmented, Select, Space, Table, Tag } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useState } from 'react';
import { useApi } from '../../api/hooks';
import { BrandSelect, fromDate, PageHeader } from '../../components/common';
import { ErrorAlert } from '../../components/ErrorAlert';
import { count, money } from '../../lib/format';
import { clientPaging } from '../../components/paging';

interface Line {
  drawId: number;
  subCategoryId: number;
  subCategoryName: string | null;
  gameType: string;
  tier: string | null;
  position: string;
  tickets: number;
  ticketCommission: string;
  winCommission: string;
}
interface Report {
  lines: Line[];
  totals: { tickets: number; ticketCommission: string; winCommission: string };
}

/** Commission earned per draw, position and tier (PHP Agent Management → Commission Earned / Earned History). */
export function CommissionReportPage({ agent = false, embedded = false }: { agent?: boolean; embedded?: boolean }) {
  const [kind, setKind] = useState<'digits' | 'kubera'>('digits');
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().subtract(29, 'day'), dayjs()]);
  const [agentId, setAgentId] = useState<number | undefined>();
  const [subCategoryId, setSub] = useState<number | undefined>();
  const agents = useApi<{ id: number; name: string }[]>(agent ? null : '/admin/agents');
  const report = useApi<Report>(
    agent ? '/agent/commission-report' : '/admin/agent-commission-report',
    { kind, agentId: agent ? undefined : agentId, subCategoryId, from: fromDate(range[0]), to: fromDate(range[1]) },
    { placeholderData: (p) => p },
  );
  const t = report.data?.data.totals;
  return (
    <>
      {embedded ? null : (
        <PageHeader description="What agents earned: commission on every ticket sold and on winning tickets, per draw." />
      )}
      <Card className="panel-card" variant="borderless">
        <Space wrap style={{ marginBottom: 16 }}>
          <Segmented
            value={kind}
            onChange={(v) => {
              setKind(v as 'digits' | 'kubera');
              setSub(undefined);
            }}
            options={[
              { label: 'Digit games', value: 'digits' },
              { label: 'Kubera', value: 'kubera' },
            ]}
          />
          <DatePicker.RangePicker
            value={range}
            format="DD-MM-YYYY"
            allowClear={false}
            onChange={(v) => v && v[0] && v[1] && setRange([v[0], v[1]])}
          />
          {agent ? null : (
            <Select
              allowClear
              placeholder="All agents"
              value={agentId}
              onChange={setAgentId}
              style={{ width: 200 }}
              options={(agents.data?.data ?? []).map((a) => ({ value: a.id, label: a.name }))}
            />
          )}
          <BrandSelect
            kind={kind}
            allowClear
            placeholder="Any lottery"
            value={subCategoryId}
            onChange={setSub}
            style={{ width: 190 }}
          />
        </Space>
        {report.error ? <ErrorAlert error={report.error} /> : null}
        {t ? (
          <div className="result-stats" style={{ marginBottom: 16 }}>
            <div>
              <span>Tickets</span>
              <b>{count(t.tickets)}</b>
            </div>
            <div>
              <span>Ticket commission</span>
              <b>{money(t.ticketCommission)}</b>
            </div>
            <div>
              <span>Win commission</span>
              <b>{money(t.winCommission)}</b>
            </div>
          </div>
        ) : null}
        <Table<Line>
          size="middle"
          rowKey={(l) => `${l.drawId}-${l.position}-${l.gameType}-${l.tier ?? ''}`}
          loading={report.isFetching}
          dataSource={report.data?.data.lines ?? []}
          pagination={clientPaging}
          locale={{ emptyText: 'No commission in these dates' }}
          columns={[
            { title: 'Draw', dataIndex: 'drawId', render: (id: number) => <span className="muted">#{id}</span> },
            { title: 'Lottery', dataIndex: 'subCategoryName' },
            {
              title: 'Game',
              render: (_, l) => (
                <Tag>
                  {l.gameType}
                  {l.tier && l.tier !== 'Normal' ? ` · ${l.tier}` : ''}
                </Tag>
              ),
            },
            { title: 'Position', dataIndex: 'position' },
            { title: 'Tickets', dataIndex: 'tickets', align: 'right', render: (n: number) => count(n) },
            { title: 'Ticket commission', dataIndex: 'ticketCommission', align: 'right', render: money },
            { title: 'Win commission', dataIndex: 'winCommission', align: 'right', render: money },
          ]}
        />
      </Card>
    </>
  );
}
