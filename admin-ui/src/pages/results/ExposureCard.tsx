import { CheckCircleFilled, ExclamationCircleFilled } from '@ant-design/icons';
import { Card, Tag, Tooltip } from 'antd';
import { Table } from '../../components/ExcelTable';
import { useApi } from '../../api/hooks';
import { ErrorAlert } from '../../components/ErrorAlert';
import { count, money } from '../../lib/format';
import { STATUS } from '../../theme';

/*
 * Plan P3 / R3: what each number of the draw would cost if it wins, against the
 * draw's cap. One measure per row — a thin bar of the liability on the cap's scale
 * with the cap marked; over / within the cap is told by an icon and a label.
 */

interface Exposure {
  mode: 'off' | 'report' | 'enforce';
  cap: string;
  capPercent: number;
  capMinimum: string;
  expectedSales: string;
  historyDraws: number;
  salesSoFar: string;
  ticketsSoFar: number;
  numbersOverCap: number;
  rows: {
    game: string;
    position: string;
    number: string;
    tickets: number;
    topPrize: string;
    liability: string;
    percentOfCap: number | null;
    overCap: boolean;
  }[];
}

const MODE = {
  off: { label: 'Not checked', color: 'default' },
  report: { label: 'Shown only — purchases are not limited', color: 'gold' },
  enforce: { label: 'Enforced — purchases over the cap are refused', color: 'green' },
} as const;

function CapBar({ percent }: { percent: number | null }) {
  if (percent === null) return <span className="muted">—</span>;
  const scale = Math.max(100, percent);
  const width = (percent / scale) * 100;
  const mark = (100 / scale) * 100;
  const over = percent > 100;
  return (
    <div className="flex items-center gap-3" style={{ minWidth: 200 }}>
      <div
        className="relative h-2 flex-1 rounded"
        style={{ background: '#eef1f5' }}
        role="img"
        aria-label={`${percent}% of the cap`}
      >
        <div className="absolute inset-y-0 left-0 rounded" style={{ width: `${width}%`, background: '#64748b' }} />
        <div
          className="absolute"
          style={{ left: `${mark}%`, top: -4, bottom: -4, width: 2, background: '#0f172a', borderRadius: 1 }}
        />
      </div>
      <span className="flex w-28 items-center gap-1 text-[13px]">
        {over ? (
          <ExclamationCircleFilled style={{ color: STATUS.critical }} />
        ) : (
          <CheckCircleFilled style={{ color: STATUS.good }} />
        )}
        <b className="tabular">{percent}%</b>
        <span className="muted text-xs">{over ? 'over cap' : 'of cap'}</span>
      </span>
    </div>
  );
}

export function ExposureCard({ kind, drawId }: { kind: 'digits' | 'kubera'; drawId: number }) {
  const exposure = useApi<Exposure>(`${kind === 'digits' ? '/admin/draws' : '/admin/kubera-draws'}/${drawId}/exposure`);
  const data = exposure.data?.data;
  if (exposure.error) return <ErrorAlert error={exposure.error} />;
  return (
    <Card
      className="panel-card"
      variant="borderless"
      title={
        <span>
          Exposure per number{' '}
          {data ? (
            <Tag color={MODE[data.mode].color} style={{ marginInlineStart: 8 }}>
              {MODE[data.mode].label}
            </Tag>
          ) : null}
        </span>
      }
    >
      {data ? (
        <>
          <div className="result-stats" style={{ marginBottom: 12 }}>
            <div>
              <span>Cap per number</span>
              <Tooltip
                title={`${data.capPercent}% of the expected sales (average of the last ${data.historyDraws} declared draws), at least ${money(data.capMinimum)}`}
              >
                <b>{money(data.cap)}</b>
              </Tooltip>
            </div>
            <div>
              <span>Expected sales</span>
              <b>{money(data.expectedSales)}</b>
            </div>
            <div>
              <span>Sold so far</span>
              <b>
                {money(data.salesSoFar)}{' '}
                <span className="muted text-sm font-medium">· {count(data.ticketsSoFar)} tickets</span>
              </b>
            </div>
            <div>
              <span>Numbers over the cap</span>
              <b>{count(data.numbersOverCap)}</b>
            </div>
          </div>
          <Table<Exposure['rows'][number]>
            size="small"
            rowKey={(r) => `${r.game}-${r.position}-${r.number}`}
            dataSource={data.rows.slice(0, 10)}
            pagination={false}
            locale={{ emptyText: 'No tickets sold for this draw' }}
            columns={[
              {
                title: 'Number',
                render: (_, r) => (
                  <span>
                    <span className="mono-number">{r.number}</span>{' '}
                    <Tag>
                      {r.game} · {r.position}
                    </Tag>
                  </span>
                ),
              },
              { title: 'Tickets', dataIndex: 'tickets', align: 'right', render: (n: number) => count(n) },
              { title: 'Top prize', dataIndex: 'topPrize', align: 'right', render: money },
              {
                title: 'Would pay',
                dataIndex: 'liability',
                align: 'right',
                render: (v: string) => <b className="tabular">{money(v)}</b>,
              },
              { title: 'Against the cap', render: (_, r) => <CapBar percent={r.percentOfCap} /> },
            ]}
          />
          <p className="muted" style={{ marginTop: 8, marginBottom: 0, fontSize: 12 }}>
            The ten numbers that would cost most if they win. This limits sales only — it never decides the result.
          </p>
        </>
      ) : null}
    </Card>
  );
}
