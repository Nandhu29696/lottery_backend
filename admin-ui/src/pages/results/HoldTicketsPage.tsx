import { DownloadOutlined } from '@ant-design/icons';
import {
  App,
  Button,
  Card,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popover,
  Segmented,
  Select,
  Space,
  Tag,
  Tooltip,
} from 'antd';
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { put, useApi, useApiMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { FormModal } from '../../components/common';
import { ErrorAlert } from '../../components/ErrorAlert';
import { messageOf } from '../../lib/errors';
import { count, date, time } from '../../lib/format';
import {
  holdFileRows,
  holdTotals,
  parseSplit,
  splitExtra,
  type HoldFileKind,
  type HoldSection,
} from '../../lib/holdFiles';
import { saveBlob, xlsxBlob } from '../../lib/xlsx';

/**
 * HOLD_PLAN.md: the old shop admin's "Hold Tickets" page. No date to pick — a lottery opens
 * on its current draw (the next one today, else the latest); recent draws can be chosen.
 * Each column has the hold entered by the admin ("Hold - N") and a Hold button; there is no
 * default hold. Cells show the tickets kept per number (or the extra / sold), "Nil" when there
 * are none — a position without a hold keeps nothing and has no extra, like PHP (owner 2026-12-11).
 * Owner 2026-12-09: 1D, 2D and 3D / 4D on one screen without scrolling the page: 1D and 2D
 * as number grids, 3D / 4D as one line per game and tier (owner 2026-12-10); its numbers open in a dialog.
 * Owner 2026-12-11: click a number (1D / 2D cell, 3D / 4D tile) to give that number its own hold —
 * it replaces the position hold for that number only; 0 keeps nothing; numbers with their own hold
 * are outlined and listed above the board.
 */

interface NumberHold {
  position: string;
  typeId: number | null;
  typeName: string | null;
  number: string;
  count: number;
}

/** A number picked on the board, to give it its own hold. */
interface Pick {
  section: HoldSection;
  position: string;
  number: string;
}

interface HoldTickets {
  lotteries: { subCategoryId: number; lottery: string }[];
  draws: { id: number; drawDate: string; drawTime: string; drawn: boolean }[];
  draw: { id: number; subCategoryId: number; lottery: string; drawDate: string; drawTime: string } | null;
  sections: HoldSection[];
  numberHolds?: NumberHold[];
  totalTickets?: number;
  totalExtra?: number;
}

type View = 'held' | 'extra' | 'sold';

/** Owner 2026-12-14: holds and held tickets are kept apart per game group. */
type HoldGroup = '1D' | '2D' | '3D4D';
const GROUP_LABEL: Record<HoldGroup, string> = { '1D': '1D', '2D': '2D', '3D4D': '3D / 4D' };
const groupOf = (game: HoldSection['game']): HoldGroup => (game === '3D' || game === '4D' ? '3D4D' : game);
const GROUP_POSITIONS: Record<HoldGroup, string> = {
  '1D': 'A, B and C',
  '2D': 'AB, BC and AC',
  '3D4D': 'every 3D (ABC) and 4D (ABCD) tier',
};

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
  const [picked, setPicked] = useState<Pick | null>(null);
  const [holdingAll, setHoldingAll] = useState(false);
  // owner 2026-12-14: show and hold one game group at a time (or all, to look only)
  const [game, setGame] = useState<HoldGroup | 'all'>('all');
  const data = useApi<HoldTickets>(
    '/admin/hold-tickets',
    { subCategoryId: lottery, drawId },
    { placeholderData: (p) => p },
  );
  const hold = useApiMutation(
    (v: { position: string; typeId: number | null; count: number }) => put(`/admin/draws/${draw!.id}/holds`, v),
    { refresh: ['/admin/hold-tickets', '/admin/draws/'], done: (r) => (r.status === 200 ? 'Hold saved' : 'Saved') },
  );
  // one hold for every position of ONE game group of the draw (owner 2026-12-14: never across groups)
  const holdAll = useApiMutation(
    (v: { count: number; game: HoldGroup }) => put(`/admin/draws/${draw!.id}/holds/all`, v),
    {
      refresh: ['/admin/hold-tickets', '/admin/draws/'],
      done: (r) => {
        const d = r.data as { count?: number; group?: HoldGroup } | undefined;
        const label = d?.group ? GROUP_LABEL[d.group] : '';
        return (d?.count ?? 0) === 0
          ? `${label} position holds removed`
          : `Hold ${d?.count} set on every ${label} position`;
      },
    },
  );
  const numberHold = useApiMutation(
    (v: { position: string; typeId: number | null; number: string; count: number | null }) =>
      put(`/admin/draws/${draw!.id}/number-holds`, v),
    {
      refresh: ['/admin/hold-tickets', '/admin/draws/'],
      done: (r) =>
        r.status === 200 && (r.data as { action?: string } | undefined)?.action === 'removed'
          ? 'Number uses the position hold again'
          : 'Number hold saved',
    },
  );
  const result = data.data?.data;
  const draw = result?.draw ?? null;
  const allSections = result?.sections ?? [];
  const ofGame = (all: HoldSection[]) => (game === 'all' ? all : all.filter((x) => groupOf(x.game) === game));
  const sections = ofGame(allSections);
  const totals = holdTotals(sections);
  // owner 2026-12-26: held and extra tickets as two Excel files, of the game shown
  const [saving, setSaving] = useState<HoldFileKind | null>(null);
  // owner 2027-01-01: the extra tickets can be split into several files (null = the dialog is closed)
  const [splitting, setSplitting] = useState(false);
  const save = async (kind: HoldFileKind, split = '') => {
    setSaving(kind);
    try {
      // the file has the tickets of this moment, not of when the page was opened
      const fresh = (await data.refetch({ throwOnError: true })).data?.data;
      if (!fresh?.draw) return;
      const { lottery: name, drawDate, drawTime } = fresh.draw;
      const when = { date: date(drawDate), time: time(drawTime) };
      const all = ofGame(fresh.sections);
      const sizes = parseSplit(split);
      const title = `${kind === 'held' ? 'hold' : 'extra'}_tickets`;
      const stamp = `${drawDate}_${drawTime.replace(/:/g, '-')}`;
      const suffix = game === 'all' ? '' : `_${game}`;
      // the sheets have only the draw date and time, so the file name says the lottery
      const of = `_${name.trim().toLowerCase().replace(/\W+/g, '_')}`;
      const download = (from: HoldSection[], part?: number) => {
        const file = holdFileRows(kind, when, from, part);
        const name = `${title}${part ? `_${part}` : ''}${of}${suffix}_${stamp}.xlsx`;
        saveBlob(xlsxBlob(title, [], file.rows, file.bold), name);
      };
      if (!sizes) download(all);
      else
        for (const [i, part] of splitExtra(all, sizes).entries()) {
          // browsers drop downloads started at the same moment
          if (i) await new Promise((done) => setTimeout(done, 400));
          download(part, i + 1);
        }
      setSplitting(false);
    } catch (e) {
      message.error(messageOf(e));
    } finally {
      setSaving(null);
    }
  };
  const numberHolds = (result?.numberHolds ?? []).filter(
    (h) => game === 'all' || sections.some((x) => x.positions.includes(h.position) && x.typeId === h.typeId),
  );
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
            <Segmented
              aria-label="Game"
              value={game}
              onChange={(v) => setGame(v as HoldGroup | 'all')}
              options={[
                { value: 'all', label: 'All games' },
                { value: '1D', label: '1D' },
                { value: '2D', label: '2D' },
                { value: '3D4D', label: '3D / 4D' },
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
              disabled={!draw || data.isPlaceholderData}
              loading={saving === 'held'}
              onClick={() => void save('held')}
            >
              Hold Tickets ({count(totals.held)})
            </Button>
            <Button
              icon={<DownloadOutlined />}
              disabled={!draw || data.isPlaceholderData}
              loading={saving === 'extra'}
              onClick={() => (totals.extra ? setSplitting(true) : void save('extra'))}
              style={draw ? { background: '#16a34a', borderColor: '#16a34a', color: '#fff' } : undefined}
            >
              Extra Tickets ({count(totals.extra)})
            </Button>
            {canHold ? (
              <Button disabled={!draw || !allSections.length} onClick={() => setHoldingAll(true)}>
                {game === 'all' ? 'Hold all…' : `Hold all ${GROUP_LABEL[game]}`}
              </Button>
            ) : null}
          </Space>
        </Space>
      </Card>

      {data.error ? <ErrorAlert error={data.error} /> : null}
      {result && !draw ? (
        <Card className="panel-card" variant="borderless">
          <Empty description="No recent draw for this lottery" />
        </Card>
      ) : null}

      {draw && allSections.length && !sections.length ? (
        <Card className="panel-card" variant="borderless">
          <Empty description={`No ${game === 'all' ? '' : GROUP_LABEL[game]} positions in this lottery`} />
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
            <span
              className="muted"
              title={`The first tickets up to the hold are kept. A number with its own hold uses it in place of the position hold.${canHold ? ' Click a number to hold it.' : ''}`}
            >
              <b>{view === 'held' ? 'Tickets kept' : view === 'extra' ? 'Extra tickets' : 'Tickets sold'}</b> per number
              (the first tickets up to the hold are kept) · – none ·{' '}
              <span className="hold-key hold-full">at the hold</span>{' '}
              <span className="hold-key hold-extra">has extra</span> ·{' '}
              <span className="hold-key hold-own">own hold</span> ·{' '}
              {canHold ? 'click a number to hold it' : 'hover for details'}
            </span>
            <span className="hold-summary">
              <NumberHoldList
                holds={numberHolds}
                canHold={canHold}
                small
                onOpen={(h) => {
                  const section = sections.find((x) => x.positions.includes(h.position) && x.typeId === h.typeId);
                  if (canHold && section) setPicked({ section, position: h.position, number: h.number });
                }}
                onRemove={(h) =>
                  void numberHold.mutateAsync({ position: h.position, typeId: h.typeId, number: h.number, count: null })
                }
              />
              {game === 'all' ? null : <Tag>{GROUP_LABEL[game]}</Tag>}
              <b>{count(totals.sold)}</b> tickets sold · <b>{count(totals.held)}</b> held · <b>{count(totals.extra)}</b>{' '}
              extra
              {totals.noHold ? (
                <Tooltip title="Sold on positions without a hold: in neither the Hold nor the Extra file">
                  {' '}
                  · <b>{count(totals.noHold)}</b> no hold
                </Tooltip>
              ) : null}
            </span>
          </div>
          <HoldBoard
            sections={sections}
            view={view}
            canHold={canHold && Boolean(draw)}
            onHold={(position, section) => setEditing({ position, section })}
            onPick={canHold && draw ? setPicked : undefined}
          />
        </Card>
      ) : null}

      <SplitModal
        open={splitting}
        sections={sections}
        saving={saving === 'extra'}
        onClose={() => setSplitting(false)}
        onDownload={(split) => void save('extra', split)}
      />

      <FormModal<{ count: number }>
        open={editing !== null}
        title={editing ? `Hold ${sectionTitle(editing.section)} · ${editing.position}` : ''}
        okText="Save hold"
        // owner 2026-12-11: the box starts empty when there is no hold (no default 0)
        initialValues={editing ? { count: editing.section.holds[editing.position] ?? undefined } : undefined}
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

      <FormModal<{ game: HoldGroup; count: number }>
        open={holdingAll}
        title="Hold all positions of one game"
        okText="Save hold"
        // owner 2026-12-27: 1D is chosen on opening, unless the page already shows one game
        initialValues={{ game: game === 'all' ? '1D' : game }}
        onClose={() => setHoldingAll(false)}
        onSubmit={async (v) => {
          const r = await holdAll.mutateAsync({ count: v.count, game: v.game });
          setGame(v.game);
          return r;
        }}
      >
        {(form) => (
          <>
            <Form.Item
              name="game"
              label="Game"
              rules={[{ required: true, message: 'Choose the game to hold' }]}
              extra="Only this game changes; the holds of the other games are kept."
            >
              <Segmented
                block
                options={(['1D', '2D', '3D4D'] as HoldGroup[]).map((g) => ({ value: g, label: GROUP_LABEL[g] }))}
              />
            </Form.Item>
            <Form.Item noStyle shouldUpdate={(a, b) => a.game !== b.game}>
              {() => {
                const g = form.getFieldValue('game') as HoldGroup | undefined;
                return (
                  <Form.Item
                    name="count"
                    label="Tickets kept per number"
                    extra={
                      g
                        ? `Sets this hold on ${GROUP_POSITIONS[g]} of this draw. Numbers with their own hold keep it. 0 removes the ${GROUP_LABEL[g]} position holds.`
                        : 'Choose the game above; only that game is changed.'
                    }
                    rules={[{ required: true }]}
                  >
                    <InputNumber min={0} style={{ width: 200 }} />
                  </Form.Item>
                );
              }}
            </Form.Item>
          </>
        )}
      </FormModal>

      <NumberHoldModal
        picked={picked}
        saving={numberHold.isPending}
        onClose={() => setPicked(null)}
        onSave={async (value) => {
          await numberHold.mutateAsync({
            position: picked!.position,
            typeId: picked!.section.typeId,
            number: picked!.number,
            count: value,
          });
          setPicked(null);
        }}
      />
    </>
  );
}

/**
 * Owner 2026-12-11: the numbers with their own hold — a "Number holds · N" button on the board's
 * legend line (the toolbar keeps its height) that lists them: click one to change it, × to remove it.
 */
function NumberHoldList(props: {
  holds: NumberHold[];
  canHold: boolean;
  onOpen: (h: NumberHold) => void;
  onRemove: (h: NumberHold) => void;
  small?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!props.holds.length) return null;
  const list = (
    <div className="hold-number-more">
      {props.holds.map((h) => (
        <Tag
          key={`${h.position}-${h.typeId ?? 0}-${h.number}`}
          className="hold-number-tag"
          closable={props.canHold}
          onClose={(e) => {
            e.preventDefault();
            props.onRemove(h);
          }}
          onClick={() => {
            setOpen(false);
            props.onOpen(h);
          }}
        >
          {h.typeName ? `${h.typeName} ` : ''}
          {h.position}-{h.number} = {count(h.count)}
        </Tag>
      ))}
    </div>
  );
  return (
    <Popover
      content={list}
      title="Numbers with their own hold"
      trigger="click"
      open={open}
      onOpenChange={setOpen}
      placement="bottomRight"
    >
      <Button className="hold-number-button" size={props.small ? 'small' : undefined}>
        Number holds · {count(props.holds.length)}
      </Button>
    </Popover>
  );
}

/** Owner 2026-12-11: one number's own hold (replaces the position hold for that number). */
function NumberHoldModal(props: {
  picked: Pick | null;
  saving: boolean;
  onClose: () => void;
  onSave: (value: number | null) => Promise<void>;
}) {
  const { picked } = props;
  const [value, setValue] = useState<number | null>(null);
  const [lastPicked, setLastPicked] = useState(picked);
  const row = picked ? picked.section.rows.find((r) => r.number === picked.number) : undefined;
  const own = picked ? (row?.own[picked.position] ?? null) : null;
  if (picked !== lastPicked) {
    setLastPicked(picked);
    // owner 2026-12-11: empty unless the number already has its own hold (no default 0)
    if (picked) setValue(own);
  }
  if (!picked) return null;
  const positionHold = picked.section.holds[picked.position] ?? null;
  const n = (v: number | null | undefined) => count(v ?? 0);
  const save = (v: number | null) => props.onSave(v).catch(() => undefined);
  return (
    <Modal
      open
      title={`Hold number ${picked.number} · ${typeLabel(picked.section)} ${picked.position}`}
      onCancel={props.onClose}
      destroyOnHidden
      footer={[
        own !== null ? (
          <Button key="reset" onClick={() => void save(null)} disabled={props.saving}>
            Use position hold
          </Button>
        ) : null,
        <Button key="cancel" onClick={props.onClose}>
          Cancel
        </Button>,
        <Button
          key="save"
          type="primary"
          loading={props.saving}
          disabled={value === null}
          onClick={() => void save(value)}
        >
          Save hold
        </Button>,
      ]}
    >
      <p className="muted" style={{ marginTop: 0 }}>
        Sold {n(row?.sold[picked.position])} · held {n(row?.held[picked.position])} · extra{' '}
        {n(row?.extra[picked.position])}
      </p>
      <p>
        Position hold: <b>{positionHold === null ? 'none' : count(positionHold)}</b> (the other numbers keep it)
        {own !== null ? (
          <>
            {' '}
            · this number now: <b>{count(own)}</b>
          </>
        ) : null}
      </p>
      <Form layout="vertical">
        <Form.Item
          label="Tickets kept for this number"
          extra="Replaces the position hold for this number only. 0 keeps nothing (all of it is extra)."
        >
          <InputNumber
            min={0}
            precision={0}
            style={{ width: 200 }}
            autoFocus
            value={value}
            onChange={(v) => setValue(typeof v === 'number' ? v : null)}
            onPressEnter={() => value !== null && void save(value)}
          />
        </Form.Item>
      </Form>
    </Modal>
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

/**
 * The number in one cell: blank when there are none ("Nil"), red when it has extra, amber at the hold,
 * outlined when the number has its own hold (owner 2026-12-11). Clickable to hold the number.
 */
function HoldCell({
  section,
  row,
  position,
  view,
  number,
  onPick,
}: {
  section: HoldSection;
  row?: Row;
  position: string;
  view: View;
  number: string;
  onPick?: (p: Pick) => void;
}) {
  const value = row ? row[view][position] : null;
  const sold = row?.sold[position] ?? null;
  const extra = row?.extra[position] ?? 0;
  const own = row?.own?.[position] ?? null;
  const hold = own ?? section.holds[position] ?? 0;
  const atHold = hold > 0 && (row?.held[position] ?? 0) >= hold;
  const nil = value === null || value === undefined;
  // owner 2026-12-27: a number held before any sale shows its hold (0 kept of 5), so it is seen to be saved
  const waiting = nil && view === 'held' && own !== null;
  const text = waiting ? `0/${count(own)}` : nil ? '–' : count(value);
  // owner 2026-12-10: long numbers (1,018) a size smaller so they stay inside the cell
  const cls = `hold-cell${nil && !waiting ? ' hold-nil' : ''}${extra > 0 ? ' hold-extra' : atHold ? ' hold-full' : ''}${text.length > 3 ? ' hold-long' : ''}${own !== null ? ' hold-own' : ''}${onPick ? ' hold-pickable' : ''}`;
  const ownText = own !== null ? ` · own hold ${count(own)}` : '';
  const tip =
    sold !== null
      ? `${position} ${number} · sold ${count(sold)} · held ${count(row!.held[position] ?? 0)} · extra ${count(extra)}${ownText}`
      : own !== null
        ? `${position} ${number} · nothing sold yet${ownText}`
        : onPick
          ? `${position} ${number} · click to hold this number`
          : null;
  const cell = (
    <div
      className={cls}
      onClick={onPick ? () => onPick({ section, position, number }) : undefined}
      role={onPick ? 'button' : undefined}
    >
      {text}
    </div>
  );
  return tip ? <Tooltip title={tip}>{cell}</Tooltip> : cell;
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
function OneDigitGrid(props: {
  section: HoldSection;
  view: View;
  canHold: boolean;
  onHold: (p: string) => void;
  onPick?: (p: Pick) => void;
}) {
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
            <HoldCell
              key={d}
              section={section}
              row={byNumber.get(d)}
              position={p}
              view={view}
              number={d}
              onPick={props.onPick}
            />
          ))}
        </Fragment>
      ))}
    </div>
  );
}

/** 2D: a 10 × 10 grid per position (row = first digit, column = second digit), side by side. */
function TwoDigitGrids(props: {
  section: HoldSection;
  view: View;
  canHold: boolean;
  onHold: (p: string) => void;
  onPick?: (p: Pick) => void;
}) {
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
                    number={first + second}
                    onPick={props.onPick}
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
/** Numbers with tickets (a number held before any sale is listed but not played). */
const playedCount = (s: HoldSection) => s.rows.filter((r) => rowTotal(s, r, 'sold') > 0).length;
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
  onPick?: (p: Pick) => void;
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
                    {count(playedCount(s))}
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
      <ThreeFourNumbers
        sections={sections}
        view={view}
        open={open}
        onClose={() => setOpen(null)}
        onPick={props.onPick}
      />
    </div>
  );
}

/** The 3D / 4D numbers played, as tiles per game and tier (extra first, then most tickets). */
function ThreeFourNumbers(props: {
  sections: HoldSection[];
  view: View;
  open: { key?: string; find: string } | null;
  onClose: () => void;
  onPick?: (p: Pick) => void;
}) {
  const { view, open } = props;
  const [find, setFind] = useState('');
  const [lastOpen, setLastOpen] = useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) setFind(open.find);
  }
  // owner 2026-12-11: a full 3D / 4D number that was not played can be held from "Find number"
  const holdable = (s: HoldSection) => Boolean(props.onPick) && find.length === Number(s.game[0]);
  const shown = props.sections.filter(
    (s) => (s.rows.length || holdable(s)) && (!open?.key || sectionKey(s) === open.key),
  );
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
                  {count(playedCount(s))} played
                </span>
              </div>
              {rows.length ? (
                <div className="hold-34-tiles">
                  {rows.map((r) => (
                    <div key={r.number} className="hold-tile">
                      <span className="mono-number hold-tile-number">{r.number}</span>
                      <HoldCell section={s} row={r} position={p} view={view} number={r.number} onPick={props.onPick} />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="muted hold-34-none">
                  {find ? 'Not played' : 'Nothing is extra'}
                  {holdable(s) ? (
                    <Button
                      size="small"
                      style={{ marginLeft: 8 }}
                      onClick={() => props.onPick!({ section: s, position: p, number: find })}
                    >
                      Hold {find}
                    </Button>
                  ) : null}
                </div>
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
  onPick?: (p: Pick) => void;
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
          <OneDigitGrid
            section={s}
            view={props.view}
            canHold={props.canHold}
            onHold={(p) => props.onHold(p, s)}
            onPick={props.onPick}
          />
        ))}
        {rest.length ? (
          <ThreeFourPanel
            sections={rest}
            view={props.view}
            canHold={props.canHold}
            onHold={props.onHold}
            onPick={props.onPick}
          />
        ) : null}
      </div>
      {two ? (
        <div className="hold-panel">
          <TwoDigitGrids
            section={two}
            view={props.view}
            canHold={props.canHold}
            onHold={(p) => props.onHold(p, two)}
            onPick={props.onPick}
          />
        </div>
      ) : null}
    </div>
  );
}

/** Extra Tickets: asks how to split them, and shows how many tickets each file gets. */
function SplitModal(props: {
  open: boolean;
  sections: HoldSection[];
  saving: boolean;
  onClose: () => void;
  onDownload: (split: string) => void;
}) {
  const [text, setText] = useState('');
  const total = holdTotals(props.sections).extra;
  let parts: number[] = [total];
  let error = '';
  try {
    const split = props.open ? parseSplit(text) : null;
    if (split) parts = splitExtra(props.sections, split).map((p) => holdTotals(p).extra);
  } catch (e) {
    error = (e as Error).message;
  }
  const files = `${parts.length} Excel file${parts.length === 1 ? '' : 's'}`;
  return (
    <Modal
      open={props.open}
      title={`Extra tickets (${count(total)})`}
      okText={error ? 'Download' : `Download ${files}`}
      okButtonProps={{ disabled: Boolean(error), icon: <DownloadOutlined /> }}
      confirmLoading={props.saving}
      onOk={() => props.onDownload(text)}
      onCancel={props.onClose}
      width={480}
    >
      <Form layout="vertical" requiredMark={false} style={{ marginTop: 12 }}>
        <Form.Item
          label="How many tickets of each number in one file?"
          htmlFor="extra-split"
          validateStatus={error ? 'error' : undefined}
          help={error || undefined}
          extra="20 = files of 20 each. 40, 30, 20 = files of those sizes; what is left is the last file. Empty = one file with all."
        >
          <Input
            id="extra-split"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPressEnter={() => !error && !props.saving && props.onDownload(text)}
            placeholder="e.g. 20 or 40, 30, 20"
            autoFocus
            allowClear
          />
        </Form.Item>
      </Form>
      {error ? null : (
        <Space wrap size={[6, 6]} aria-label="Files">
          {parts.map((n, i) => (
            <Tag key={i} color="green">
              {parts.length === 1 ? 'Extra' : `Extra ${i + 1}`}: <b>{count(n)}</b> ticket{n === 1 ? '' : 's'}
            </Tag>
          ))}
        </Space>
      )}
    </Modal>
  );
}
