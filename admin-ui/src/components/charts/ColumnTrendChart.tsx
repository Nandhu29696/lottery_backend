import { useEffect, useMemo, useRef, useState } from 'react';
import { niceTicks } from '../../lib/chart';
import { BRAND, VIZ } from '../../theme';

/**
 * Stacked columns per day plus an optional line on the SAME axis (one unit, one
 * scale — never a second axis). Mark specs from the dataviz method: columns ≤ 24px
 * wide with a 4px rounded top and a square base, a 2px surface gap between stacked
 * parts, a 2px line with an end marker ringed in the surface colour, solid hairline
 * gridlines, a direct label at the line's end. Every column is a hover / focus
 * target (the whole band, bigger than the mark) with one tooltip listing every
 * series; the table view next to the chart keeps every value reachable without it.
 */

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
  values: number[];
}

export interface ColumnTrendChartProps {
  /** x categories (ISO dates) */
  labels: string[];
  /** formatted x label */
  formatLabel: (label: string) => string;
  stacks: ChartSeries[];
  line?: ChartSeries;
  /** full value for the tooltip */
  formatValue: (value: number) => string;
  /** short value for axis ticks */
  formatTick: (value: number) => string;
  /** what the chart shows, for screen readers */
  title: string;
  height?: number;
  /** label of the stacked total row in the tooltip */
  totalLabel?: string;
}

const MARGIN = { top: 14, right: 16, bottom: 30, left: 60 };
const GAP = 2;

/** A column part with a 4px rounded top (data end) and a square base. */
function topRounded(x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + radius}Q${x},${y} ${x + radius},${y}H${x + w - radius}Q${x + w},${y} ${x + w},${y + radius}V${y + h}Z`;
}

export function ColumnTrendChart({
  labels,
  formatLabel,
  stacks,
  line,
  formatValue,
  formatTick,
  title,
  height = 300,
  totalLabel = 'Total',
}: ColumnTrendChartProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const element = wrap.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(280, Math.floor(entry.contentRect.width)));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const right = line ? MARGIN.right + 64 : MARGIN.right; // room for the line's end label
  const plotW = Math.max(40, width - MARGIN.left - right);
  const plotH = height - MARGIN.top - MARGIN.bottom;
  const n = labels.length;

  const totals = useMemo(
    () => labels.map((_, i) => stacks.reduce((sum, s) => sum + (s.values[i] ?? 0), 0)),
    [labels, stacks],
  );
  const max = Math.max(1, ...totals, ...(line ? line.values : [0]));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1]!;
  const y = (v: number) => MARGIN.top + plotH - (v / top) * plotH;
  const band = plotW / Math.max(1, n);
  const colW = Math.max(2, Math.min(24, band * 0.62));
  const cx = (i: number) => MARGIN.left + band * (i + 0.5);
  const every = Math.max(1, Math.ceil(64 / band)); // x labels at least ~64px apart

  const linePath = line
    ? line.values.map((v, i) => `${i === 0 ? 'M' : 'L'}${cx(i).toFixed(1)},${y(v).toFixed(1)}`).join('')
    : '';
  const last = n - 1;

  // tooltip beside the column (right side, else left side), always kept inside the chart
  const TIP_W = 184;
  let tooltipLeft = 0;
  if (active !== null) {
    tooltipLeft = cx(active) + colW / 2 + 12;
    if (tooltipLeft + TIP_W > width) tooltipLeft = cx(active) - colW / 2 - 12 - TIP_W;
    tooltipLeft = Math.max(0, Math.min(tooltipLeft, width - TIP_W));
  }

  return (
    <div className="chart-wrap" ref={wrap} onPointerLeave={() => setActive(null)}>
      <svg width={width} height={height} role="img" aria-label={title}>
        {/* gridlines + y ticks */}
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={MARGIN.left}
              x2={MARGIN.left + plotW}
              y1={y(t)}
              y2={y(t)}
              stroke={t === 0 ? VIZ.axis : VIZ.grid}
              strokeWidth={1}
            />
            <text
              x={MARGIN.left - 10}
              y={y(t)}
              dy="0.32em"
              textAnchor="end"
              fontSize={11}
              fill={BRAND.inkMuted}
              className="tabular"
            >
              {formatTick(t)}
            </text>
          </g>
        ))}

        {/* columns */}
        {labels.map((label, i) => {
          let base = y(0);
          const parts = stacks.map((s) => ({ s, v: s.values[i] ?? 0 })).filter((p) => p.v > 0);
          const dim = active !== null && active !== i;
          const summary = `${formatLabel(label)}: ${stacks.map((s) => `${s.label} ${formatValue(s.values[i] ?? 0)}`).join(', ')}${
            line ? `, ${line.label} ${formatValue(line.values[i] ?? 0)}` : ''
          }`;
          return (
            <g
              key={label}
              className="chart-col"
              tabIndex={0}
              aria-label={summary}
              onPointerEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              opacity={dim ? 0.45 : 1}
            >
              <rect
                className="chart-hit"
                x={MARGIN.left + band * i}
                y={MARGIN.top}
                width={band}
                height={plotH}
                fill={active === i ? 'rgba(79,70,229,0.05)' : 'transparent'}
              />
              {parts.map((p, k) => {
                const h = (p.v / top) * plotH;
                const gap = k > 0 ? GAP : 0; // surface gap between stacked parts
                const yTop = base - h;
                const shapeH = Math.max(0.5, h - gap);
                const isTop = k === parts.length - 1;
                const x = cx(i) - colW / 2;
                const node = isTop ? (
                  <path key={p.s.key} d={topRounded(x, yTop, colW, shapeH, 4)} fill={p.s.color} />
                ) : (
                  <rect key={p.s.key} x={x} y={yTop} width={colW} height={shapeH} fill={p.s.color} />
                );
                base = yTop;
                return node;
              })}
            </g>
          );
        })}

        {/* line on the same axis, end marker + direct label */}
        {line && n > 0 ? (
          <g pointerEvents="none">
            <path
              d={linePath}
              fill="none"
              stroke={line.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {[last, ...(active !== null && active !== last ? [active] : [])].map((i) => (
              <circle
                key={i}
                cx={cx(i)}
                cy={y(line.values[i] ?? 0)}
                r={4}
                fill={line.color}
                stroke={BRAND.surface}
                strokeWidth={2}
              />
            ))}
            <text x={cx(last) + 10} y={y(line.values[last] ?? 0)} dy="0.32em" fontSize={11} fill={BRAND.inkSecondary}>
              {line.label}
            </text>
          </g>
        ) : null}

        {/* x labels */}
        {labels.map((label, i) =>
          (last - i) % every === 0 ? (
            <text
              key={label}
              x={cx(i)}
              y={MARGIN.top + plotH + 18}
              textAnchor="middle"
              fontSize={11}
              fill={BRAND.inkMuted}
            >
              {formatLabel(label)}
            </text>
          ) : null,
        )}
      </svg>

      {active !== null ? (
        <div
          className="chart-tooltip"
          style={{
            left: tooltipLeft,
            width: TIP_W,
            top: MARGIN.top,
          }}
          role="status"
        >
          <div className="chart-tooltip-title">{formatLabel(labels[active]!)}</div>
          {[...stacks].reverse().map((s) => (
            <div key={s.key} className="chart-tooltip-row">
              <span>
                <span className="chart-tooltip-key" style={{ background: s.color }} />
                {s.label}
              </span>
              <b>{formatValue(s.values[active] ?? 0)}</b>
            </div>
          ))}
          {stacks.length > 1 ? (
            <div className="chart-tooltip-row">
              <span>{totalLabel}</span>
              <b>{formatValue(totals[active] ?? 0)}</b>
            </div>
          ) : null}
          {line ? (
            <div className="chart-tooltip-row">
              <span>
                <span className="chart-tooltip-key" style={{ background: line.color }} />
                {line.label}
              </span>
              <b>{formatValue(line.values[active] ?? 0)}</b>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
