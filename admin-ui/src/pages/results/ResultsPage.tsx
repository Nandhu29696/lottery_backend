import { CalendarOutlined, TrophyOutlined } from '@ant-design/icons';
import { Card, Empty, Tag } from 'antd';
import dayjs from 'dayjs';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { useApi } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { PageHeader } from '../../components/common';
import { count, date, time } from '../../lib/format';
import type { DrawRow } from '../draws/DrawsPage';
import { DigitBiddingCard, KuberaBiddingCard } from './Bidding';
import { DrawPicker, drawState, nowIst } from './DrawPicker';
import { ResultPanel } from './ResultPanel';
import { ExposureCard } from './ExposureCard';

type Kind = 'digits' | 'kubera';

/**
 * Results of digit or Kubera draws (PHP "View Ticket" + "View Result"): pick a day
 * and a draw, see what was played, hold tickets, then declare — with a payout
 * preview and, for managers, super admin approval.
 */
/**
 * Owner 2026-12-14: where a draw stands, so it is clear when a result may be declared:
 * sales open → sales closed (waiting for the draw time) → result due → declared.
 */
type Stage = 'open' | 'closed' | 'due' | 'declared';
function stageOf(d: DrawRow, now = nowIst()): Stage {
  if (d.resultDeclared) return 'declared';
  if (`${d.drawDate} ${d.endTime}` > now) return 'open';
  return drawState(d, now) === 'due' ? 'due' : 'closed';
}
const STAGE: Record<Stage, { color: string; label: (d: DrawRow) => string }> = {
  open: { color: 'processing', label: (d) => `Sales open until ${time(d.endTime)}` },
  closed: { color: 'warning', label: (d) => `Sales closed · result after ${time(d.drawTime)}` },
  due: { color: 'error', label: () => 'Result due' },
  declared: { color: 'success', label: () => 'Result declared' },
};

export function ResultsPage({ kind }: { kind: Kind }) {
  const { identity } = useAuth();
  const [params, setParams] = useSearchParams();
  const day = params.get('date') ?? dayjs().format('YYYY-MM-DD');
  const brand = Number(params.get('lottery') ?? 0);
  const selected = params.get('draw') ? Number(params.get('draw')) : null;
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };

  const draws = useApi<DrawRow[]>(kind === 'digits' ? '/admin/draws' : '/admin/kubera-draws', {
    from: day,
    to: day,
    subCategoryId: brand || undefined,
    limit: 100,
  });
  const rows = [...(draws.data?.data ?? [])].sort((a, b) => a.drawTime.localeCompare(b.drawTime));
  const draw = rows.find((d) => d.id === selected) ?? null;

  // open the first draw that needs a result (else the first draw) when none is chosen
  useEffect(() => {
    if (selected === null && rows.length) {
      const first = rows.find((d) => drawState(d) === 'due') ?? rows[0]!;
      set({ draw: String(first.id) });
    }
  }, [selected, rows.length]);

  const bidding = can(identity, ['reports.bidding']);

  return (
    <>
      <PageHeader
        description={
          kind === 'digits'
            ? 'Choose a draw to see what was played, hold tickets and declare the 4-digit result. Winners are paid when the result is declared.'
            : 'Choose a Kubera draw to see the bidding per position and declare one digit for each position A–J.'
        }
      />
      <div className="results-layout">
        <DrawPicker
          kind={kind}
          draws={rows}
          loading={draws.isLoading}
          date={day}
          brand={brand}
          selected={selected}
          onDate={(d) => set({ date: d, draw: null })}
          onBrand={(b) => set({ lottery: b ? String(b) : null, draw: null })}
          onSelect={(id) => set({ draw: String(id) })}
        />
        <div className="dash-grid" style={{ alignContent: 'start' }}>
          {!draw ? (
            <Card className="panel-card" variant="borderless">
              <Empty description={rows.length ? 'Choose a draw on the left' : 'No draws on this day'} />
            </Card>
          ) : (
            <>
              <section className="draw-banner">
                <div>
                  <div className="draw-banner-eyebrow">
                    <CalendarOutlined /> {date(draw.drawDate)} · {kind === 'digits' ? 'Digit draw' : 'Kubera draw'} #
                    {draw.id}
                  </div>
                  <div className="draw-banner-title">
                    {draw.subCategoryName} · {time(draw.drawTime)}
                  </div>
                  <div className="draw-banner-sub">
                    Sales {time(draw.startTime)} – {time(draw.endTime)} · {count(draw.ticketsSold)} tickets
                  </div>
                </div>
                <Tag icon={<TrophyOutlined />} color={STAGE[stageOf(draw)].color} className="draw-banner-tag">
                  {STAGE[stageOf(draw)].label(draw)}
                </Tag>
              </section>
              <ResultPanel kind={kind} drawId={draw.id} drawAt={`${draw.drawDate} ${draw.drawTime}`} />
              <ExposureCard kind={kind} drawId={draw.id} />
              {bidding ? (
                kind === 'digits' ? (
                  <DigitBiddingCard drawId={draw.id} subCategoryId={draw.subCategoryId} />
                ) : (
                  <KuberaBiddingCard drawId={draw.id} />
                )
              ) : null}
            </>
          )}
        </div>
      </div>
    </>
  );
}
