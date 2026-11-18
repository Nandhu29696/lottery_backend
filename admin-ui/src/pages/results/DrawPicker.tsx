import { DatePicker, Empty, Skeleton, Space } from 'antd';
import dayjs from 'dayjs';
import { BrandSelect } from '../../components/common';
import { count, time } from '../../lib/format';
import type { DrawRow } from '../draws/DrawsPage';

/** India time now as "YYYY-MM-DD HH:mm:ss" (draws run on IST). */
export function nowIst(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

export type DrawState = 'declared' | 'due' | 'later';

export function drawState(d: Pick<DrawRow, 'drawDate' | 'drawTime' | 'resultDeclared'>, now = nowIst()): DrawState {
  if (d.resultDeclared) return 'declared';
  return `${d.drawDate} ${d.drawTime}` <= now ? 'due' : 'later';
}

const STATE_LABEL: Record<DrawState, string> = { declared: 'Declared', due: 'Result due', later: 'Not drawn yet' };

/** Draws of one day as a selectable list (left column of the results screens). */
export function DrawPicker(props: {
  kind: 'digits' | 'kubera';
  draws: DrawRow[];
  loading: boolean;
  date: string;
  brand: number;
  selected: number | null;
  onDate: (d: string) => void;
  onBrand: (b: number) => void;
  onSelect: (id: number) => void;
}) {
  const now = nowIst();
  const rows = props.draws;

  return (
    <div className="panel-card draw-picker">
      <Space orientation="vertical" style={{ width: '100%', padding: 16, boxSizing: 'border-box' }} size={10}>
        <DatePicker
          value={dayjs(props.date)}
          format="ddd, DD MMM YYYY"
          allowClear={false}
          style={{ width: '100%' }}
          onChange={(v) => v && props.onDate(v.format('YYYY-MM-DD'))}
        />
        <BrandSelect
          kind={props.kind}
          allowAll
          value={props.brand}
          onChange={props.onBrand}
          style={{ width: '100%' }}
        />
      </Space>
      <div className="draw-picker-list" role="listbox" aria-label="Draws of the day">
        {props.loading ? (
          <div style={{ padding: 16 }}>
            <Skeleton active />
          </div>
        ) : rows.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No draws on this day" style={{ padding: 24 }} />
        ) : (
          rows.map((d) => {
            const state = drawState(d, now);
            return (
              <button
                key={d.id}
                type="button"
                role="option"
                aria-selected={props.selected === d.id}
                className={`draw-pick${props.selected === d.id ? ' is-active' : ''}`}
                onClick={() => props.onSelect(d.id)}
              >
                <span className="draw-pick-time tabular">{time(d.drawTime)}</span>
                <span className="draw-pick-main">
                  <span className="draw-pick-name">{d.subCategoryName}</span>
                  <span className="draw-pick-sub">{count(d.ticketsSold)} tickets</span>
                </span>
                <span className={`draw-pick-state state-${state}`}>{STATE_LABEL[state]}</span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
