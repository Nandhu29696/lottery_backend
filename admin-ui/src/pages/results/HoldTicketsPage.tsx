import { DownloadOutlined } from '@ant-design/icons';
import { App, Button, Card, Empty, Form, Input, InputNumber, Modal, Segmented, Select, Space, Tooltip } from 'antd';
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { download } from '../../api/client';
import { put, useApi, useApiMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { FormModal } from '../../components/common';
import { ErrorAlert } from '../../components/ErrorAlert';
import { messageOf } from '../../lib/errors';
import { count, date, time } from '../../lib/format';

/**
 * HOLD_PLAN.md: the old shop admin's "Hold Tickets" page. No date to pick — a lottery opens
 * on its current draw (the next one today, else the latest); recent draws can be chosen.
 * Each column has the hold entered by the admin ("Hold - N") and a Hold button; there is no
 * default hold. Cells show the tickets kept per number (or the extra / sold), "Nil" when the
 * number was not played on that position.
 * Owner 2026-12-09: 1D, 2D and 3D / 4D on one screen without scrolling the page: 1D and 2D
 * as number grids, 3D / 4D as one line per game and tier (owner 2026-12-10); its numbers open in a dialog.
 */

interface HoldSection {
  game: '1D' | '2D' | '3D' | '4D';
  typeId: number | null;
  typeName: string | null;
  positions: string[];
  holds: Record<string, number | null>;
  rows: {
    number: string;
    held: Record<string, number | null>;
    sold: Record<string, number | null>;
    extra: Record<string, number | null>;
  }[];
}

interface HoldTickets {
  lotteries: { subCategoryId: number; lottery: string }[];
  draws: { id: number; drawDate: string; drawTime: string; drawn: boolean }[];
  draw: { id: number; subCategoryId: number; lottery: string; drawDate: string; drawTime: string } | null;
  sections: HoldSection[];
  totalTickets?: number;
  totalExtra?: number;
}

type View = 'held' | 'extra' | 'sold';

/**
 * Height for the board card so it reaches the bottom of the screen (the grids stretch to fill
 * it). Narrow screens (1100 px or less) keep the normal page height and stack the boxes.
 */
function useFillHeight() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [height, setHeight] = useState<number>();
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (!el || window.innerWidth <= 1100) return setHeight(undefined);
      const top = el.getBoundingClientRect().top + window.scrollY;
      setHeight(Math.max(495, Math.floor(window.innerHeight - top - 48)));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  });
  return [ref, height] as const;
}

export function HoldTicketsPage() {
  const { identity } = useAuth();
  const { message } = App.useApp();
  const canHold = can(identity, ['holds.manage']);
  const [lottery, setLottery] = useState<number | undefined>();
  const [drawId, setDrawId] = useState<number | undefined>();
  const [view, setView] = useState<View>('held');
  const [editing, setEditing] = useState<{ position: string; section: HoldSection } | null>(null);
  const data = useApi<HoldTickets>(
    '/admin/hold-tickets',
    { subCategoryId: lottery, drawId },
    { placeholderData: (p) => p },
  );
  const hold = useApiMutation(
    (v: { position: string; typeId: number | null; count: number }) => put(`/admin/draws/${draw!.id}/holds`, v),
    { refresh: ['/admin/hold-tickets', '/admin/draws/'], done: (r) => (r.status === 200 ? 'Hold saved' : 'Saved') },
  );
  const result = data.data?.data;
  const draw = result?.draw ?? null;
  const save = (file: 'hold-tickets' | 'extra-tickets', fallback: string) =>
    download(`/admin/draws/${draw!.id}/${file}.csv`, undefined, fallback).catch((e: unknown) =>
      message.error(messageOf(e)),
    );
  const sections = result?.sections ?? [];
  const [boardRef, boardHeight] = useFillHeight();

  return (
    <>
      <Card className="panel-card hold-toolbar" variant="borderless" style={{ marginBottom: 12 }}>
        <Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
          <Space wrap>
            <Segmented
              value={view}
              onChange={(v) => setView(v as View)}
              options={[
                { value: 'held', label: 'Held' },
                { value: 'extra', label: 'Extra' },
                { value: 'sold', label: 'Sold' },
              ]}
            />
            <Select
              style={{ width: 170 }}
              aria-label="Lottery"
              value={draw?.subCategoryId ?? lottery}
              options={(result?.lotteries ?? []).map((l) => ({ value: l.subCategoryId, label: l.lottery }))}
              onChange={(v: number) => {
                setLottery(v);
                setDrawId(undefined);
              }}
            />
            <Select
              style={{ width: 210 }}
              aria-label="Draw"
              value={draw?.id}
              placeholder="Draw"
              options={(result?.draws ?? []).map((d) => ({
                value: d.id,
                label: `${date(d.drawDate)} ${time(d.drawTime)}${d.drawn ? '' : ' · open'}`,
              }))}
              onChange={(v: number) => setDrawId(v)}
            />
            <Button
              type="primary"
              icon={<DownloadOutlined />}
              disabled={!draw}
              onClick={() => save('hold-tickets', 'hold_tickets.csv')}
            >
              Hold Tickets
            </Button>
            <Button
              icon={<DownloadOutlined />}
              disabled={!draw}
              onClick={() => save('extra-tickets', 'extra_tickets.csv')}
              style={draw ? { background: '#16a34a', borderColor: '#16a34a', color: '#fff' } : undefined}
            >
              Extra Tickets
            </Button>
          </Space>
        </Space>
      </Card>

      {data.error ? <ErrorAlert error={data.error} /> : null}
      {result && !draw ? (
        <Card className="panel-card" variant="borderless">
          <Empty description="No recent draw for this lottery" />
        </Card>
      ) : null}

      {draw && sections.length ? (
        <Card
          ref={boardRef}
          className="panel-card hold-card"
          variant="borderless"
          style={{ opacity: data.isFetching ? 0.6 : 1, height: boardHeight }}
        >
          <div className="hold-legend">
            <span className="muted">
              <b>{view === 'held' ? 'Tickets kept' : view === 'extra' ? 'Extra tickets' : 'Tickets sold'}</b> per number
              (the first tickets up to the hold are kept) · – not played ·{' '}
              <span className="hold-key hold-full">at the hold</span>{' '}
              <span className="hold-key hold-extra">has extra</span> · hover for details
            </span>
            <span className="hold-summary">
              <b>{count(result?.totalTickets ?? 0)}</b> tickets sold · <b>{count(result?.totalExtra ?? 0)}</b> extra
            </span>
          </div>
          <HoldBoard
            sections={sections}
            view={view}
            canHold={canHold && Boolean(draw)}
            onHold={(position, section) => setEditing({ position, section })}
          />
        </Card>
      ) : null}

      <FormModal<{ count: number }>
        open={editing !== null}
        title={editing ? `Hold ${sectionTitle(editing.section)} · ${editing.position}` : ''}
        okText="Save hold"
        initialValues={editing ? { count: editing.section.holds[editing.position] ?? 0 } : undefined}
        onClose={() => setEditing(null)}
        onSubmit={(v) =>
          hold.mutateAsync({ position: editing!.position, typeId: editing!.section.typeId, count: v.count })
        }
      >
        {() => (
          <Form.Item
            name="count"
            label="Tickets kept per number"
            extra="0 removes the hold (nothing on this column is extra)."
            rules={[{ required: true }]}
          >
            <InputNumber min={0} style={{ width: 200 }} autoFocus />
          </Form.Item>
        )}
      </FormModal>
    </>
  );
}

const sectionTitle = (s: HoldSection) => `${s.game} - Hold Numbers${s.typeName ? ` - ${s.typeName}` : ''}`;
const sectionKey = (s: HoldSection) => `${s.game}-${s.typeId ?? 0}`;
type Row = HoldSection['rows'][number];

/** Totals of one game / tier. */
function sectionTotals(s: HoldSection) {
  let sold = 0;
  let extra = 0;
  for (const r of s.rows)
    for (const p of s.positions) {
      sold += r.sold[p] ?? 0;
      extra += r.extra[p] ?? 0;
    }
  return { sold, extra };
}

/** The number in one cell: blank when not played ("Nil"), red when it has extra, amber at the hold. */
function HoldCell({ section, row, position, view }: { section: HoldSection; row?: Row; position: string; view: View }) {
  const value = row ? row[view][position] : null;
  const sold = row?.sold[position] ?? null;
  const extra = row?.extra[position] ?? 0;
  const hold = section.holds[position] ?? 0;
  const atHold = hold > 0 && (row?.held[position] ?? 0) >= hold;
  const text = value === null || value === undefined ? '–' : count(value);
  // owner 2026-12-10: long numbers (1,018) a size smaller so they stay inside the cell
  const cls = `hold-cell${value === null || value === undefined ? ' hold-nil' : ''}${extra > 0 ? ' hold-extra' : atHold ? ' hold-full' : ''}${text.length > 3 ? ' hold-long' : ''}`;
  return sold === null ? (
    <div className={cls}>{text}</div>
  ) : (
    <Tooltip
      title={`${position} ${row!.number} · sold ${count(sold)} · held ${count(row!.held[position] ?? 0)} · extra ${count(extra)}`}
    >
      <div className={cls}>{text}</div>
    </Tooltip>
  );
}

function HoldButton({
  canHold,
  onHold,
  position,
}: {
  canHold: boolean;
  onHold: (p: string) => void;
  position: string;
}) {
  return canHold ? (
    <Button size="small" onClick={() => onHold(position)}>
      Hold
    </Button>
  ) : null;
}

/** 1D: one line per position (A, B, C) across the numbers 0–9. */
function OneDigitGrid(props: { section: HoldSection; view: View; canHold: boolean; onHold: (p: string) => void }) {
  const { section, view } = props;
  const byNumber = new Map(section.rows.map((r) => [r.number, r]));
  const digits = [...'0123456789'];
  return (
    <div className="hold-grid hold-grid-1d" role="table" aria-label="1D hold numbers">
      <div className="hold-head hold-pos">Position</div>
      {digits.map((d) => (
        <div key={d} className="hold-head">
          {d}
        </div>
      ))}
      {section.positions.map((p) => (
        <Fragment key={p}>
          <div className="hold-pos">
            <b>{p}</b>
            <span className="muted"> · Hold {section.holds[p] ?? 0}</span>
            <HoldButton canHold={props.canHold} onHold={props.onHold} position={p} />
          </div>
          {digits.map((d) => (
            <HoldCell key={d} section={section} row={byNumber.get(d)} position={p} view={view} />
          ))}
        </Fragment>
      ))}
    </div>
  );
}

/** 2D: a 10 × 10 grid per position (row = first digit, column = second digit), side by side. */
function TwoDigitGrids(props: { section: HoldSection; view: View; canHold: boolean; onHold: (p: string) => void }) {
  const { section, view } = props;
  const byNumber = new Map(section.rows.map((r) => [r.number, r]));
  const digits = [...'0123456789'];
  return (
    <div className="hold-2d">
      {section.positions.map((p) => (
        <div key={p} className="hold-2d-panel">
          <div className="hold-2d-title">
            <span>
              <b>2D {p}</b> <span className="muted">· Hold {section.holds[p] ?? 0}</span>
            </span>
            <HoldButton canHold={props.canHold} onHold={props.onHold} position={p} />
          </div>
          <div className="hold-grid hold-grid-2d" role="table" aria-label={`2D ${p} hold numbers`}>
            <div className="hold-head" />
            {digits.map((d) => (
              <div key={d} className="hold-head">
                {d}
              </div>
            ))}
            {digits.map((first) => (
              <Fragment key={first}>
                <div className="hold-head">{first}</div>
                {digits.map((second) => (
                  <HoldCell
                    key={second}
                    section={section}
                    row={byNumber.get(first + second)}
                    position={p}
                    view={view}
                  />
                ))}
              </Fragment>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** "3D Diamond" rather than "3D · 3D Diamond" when the type name already says the game. */
function typeLabel(s: HoldSection) {
  if (!s.typeName) return s.game;
  return s.typeName.toLowerCase().startsWith(s.game.toLowerCase()) ? s.typeName : `${s.game} · ${s.typeName}`;
}

const rowTotal = (s: HoldSection, r: Row, k: View) => s.positions.reduce((n, p) => n + (r[k][p] ?? 0), 0);
const sectionTotal = (s: HoldSection, k: View) => s.rows.reduce((n, r) => n + rowTotal(s, r, k), 0);

/**
 * 3D / 4D (owner 2026-12-10: no scrolling in the board): one line per game and tier — its
 * hold, how many numbers were played, tickets sold and extra. The numbers themselves open in
 * a dialog (click the count, or Find number).
 */
function ThreeFourPanel(props: {
  sections: HoldSection[];
  view: View;
  canHold: boolean;
  onHold: (p: string, s: HoldSection) => void;
}) {
  const { sections, view } = props;
  const [find, setFind] = useState('');
  const [open, setOpen] = useState<{ key?: string; find: string } | null>(null);
  return (
    <div className="hold-panel hold-panel-34">
      <div className="hold-panel-title">
        <b>3D / 4D</b>
        <Input.Search
          size="small"
          allowClear
          placeholder="Find number"
          style={{ width: 150 }}
          value={find}
          onChange={(e) => setFind(e.target.value.replace(/\D/g, ''))}
          onSearch={(v) => v && setOpen({ find: v.replace(/\D/g, '') })}
          aria-label="Find a 3D or 4D number"
        />
      </div>
      <div className="hold-34-table">
        <div className="hold-34-row hold-34-header muted">
          <span>Game</span>
          <span>Hold</span>
          <span>Numbers</span>
          <span>Sold</span>
          <span>Extra</span>
          <span />
        </div>
        {sections.map((s) => {
          const p = s.positions[0]!;
          const extra = sectionTotal(s, 'extra');
          return (
            <div key={sectionKey(s)} className={`hold-34-row${extra > 0 ? ' hold-34-has-extra' : ''}`}>
              <b className="hold-34-name" title={typeLabel(s)}>
                {typeLabel(s)}
              </b>
              <span>{s.holds[p] ?? 0}</span>
              <span>
                {s.rows.length ? (
                  <Button
                    type="link"
                    size="small"
                    className="hold-34-count"
                    onClick={() => setOpen({ key: sectionKey(s), find: '' })}
                  >
                    {count(s.rows.length)}
                  </Button>
                ) : (
                  <span className="muted">–</span>
                )}
              </span>
              <span>{s.rows.length ? count(sectionTotal(s, 'sold')) : <span className="muted">–</span>}</span>
              <span className={extra > 0 ? 'bad-text' : 'muted'}>{extra > 0 ? count(extra) : '–'}</span>
              <span>
                {props.canHold ? (
                  <Button size="small" onClick={() => props.onHold(p, s)}>
                    Hold
                  </Button>
                ) : null}
              </span>
            </div>
          );
        })}
      </div>
      <ThreeFourNumbers sections={sections} view={view} open={open} onClose={() => setOpen(null)} />
    </div>
  );
}

/** The 3D / 4D numbers played, as tiles per game and tier (extra first, then most tickets). */
function ThreeFourNumbers(props: {
  sections: HoldSection[];
  view: View;
  open: { key?: string; find: string } | null;
  onClose: () => void;
}) {
  const { view, open } = props;
  const [find, setFind] = useState('');
  const [lastOpen, setLastOpen] = useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) setFind(open.find);
  }
  const shown = props.sections.filter((s) => s.rows.length && (!open?.key || sectionKey(s) === open.key));
  const title = open?.key && shown[0] ? `${typeLabel(shown[0])} numbers` : '3D / 4D numbers';
  return (
    <Modal open={Boolean(open)} title={title} onCancel={props.onClose} footer={null} width={960} destroyOnHidden>
      <Input
        allowClear
        autoFocus
        placeholder="Find number"
        style={{ width: 200, marginBottom: 12 }}
        value={find}
        onChange={(e) => setFind(e.target.value.replace(/\D/g, ''))}
        aria-label="Find a 3D or 4D number"
      />
      <div className="hold-34-dialog">
        {shown.map((s) => {
          const p = s.positions[0]!;
          const rows = s.rows
            .filter((r) => !find || r.number.includes(find))
            .filter((r) => view !== 'extra' || rowTotal(s, r, 'extra') > 0)
            .sort(
              (a, b) =>
                rowTotal(s, b, 'extra') - rowTotal(s, a, 'extra') ||
                rowTotal(s, b, 'sold') - rowTotal(s, a, 'sold') ||
                a.number.localeCompare(b.number),
            );
          return (
            <div key={sectionKey(s)} className="hold-34-group">
              <div className="hold-34-head">
                <span>
                  <b>{typeLabel(s)}</b> <span className="muted">· Hold {s.holds[p] ?? 0}</span>
                </span>
                <span className="muted" style={{ fontSize: 11 }}>
                  {count(s.rows.length)} played
                </span>
              </div>
              {rows.length ? (
                <div className="hold-34-tiles">
                  {rows.map((r) => (
                    <div key={r.number} className="hold-tile">
                      <span className="mono-number hold-tile-number">{r.number}</span>
                      <HoldCell section={s} row={r} position={p} view={view} />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="muted hold-34-none">{find ? 'Not played' : 'Nothing is extra'}</div>
              )}
            </div>
          );
        })}
        {shown.length ? null : <div className="muted">No 3D / 4D tickets on this draw</div>}
      </div>
    </Modal>
  );
}

/** Owner 2026-12-09: 1D, 2D and 3D / 4D on one screen, without scrolling the page. */
function HoldBoard(props: {
  sections: HoldSection[];
  view: View;
  canHold: boolean;
  onHold: (p: string, s: HoldSection) => void;
}) {
  const one = props.sections.find((s) => s.game === '1D');
  const two = props.sections.find((s) => s.game === '2D');
  const rest = props.sections.filter((s) => s.game === '3D' || s.game === '4D');
  const panel = (s: HoldSection | undefined, title: string, body: (s: HoldSection) => ReactNode) =>
    s ? (
      <div className="hold-panel">
        <div className="hold-panel-title">
          <b>{title}</b>
          <span className="muted" style={{ fontSize: 12 }}>
            {(() => {
              const t = sectionTotals(s);
              return `${count(t.sold)} sold${t.extra ? ` · ${count(t.extra)} extra` : ''}`;
            })()}
          </span>
        </div>
        {body(s)}
      </div>
    ) : null;
  return (
    <div className="hold-board">
      <div className="hold-board-top">
        {panel(one, '1D', (s) => (
          <OneDigitGrid section={s} view={props.view} canHold={props.canHold} onHold={(p) => props.onHold(p, s)} />
        ))}
        {rest.length ? (
          <ThreeFourPanel sections={rest} view={props.view} canHold={props.canHold} onHold={props.onHold} />
        ) : null}
      </div>
      {two ? (
        <div className="hold-panel">
          <TwoDigitGrids section={two} view={props.view} canHold={props.canHold} onHold={(p) => props.onHold(p, two)} />
        </div>
      ) : null}
    </div>
  );
}
