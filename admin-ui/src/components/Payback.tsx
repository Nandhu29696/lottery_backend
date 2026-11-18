import { CheckCircleFilled, ExclamationCircleFilled, InfoCircleFilled } from '@ant-design/icons';
import { Button, Tooltip } from 'antd';
import type { ReactNode } from 'react';
import { useApi } from '../api/hooks';
import { useAuth } from '../auth/AuthProvider';
import { isAgent } from '../auth/identity';
import {
  minimumPrice,
  paybackPercent,
  paybackStatus,
  suggestedPrizes,
  type PaybackGame,
  type PaybackStatus,
} from '../lib/payback';
import { STATUS } from '../theme';

/*
 * Plan P2: payback of a prize table in the price editors. The arithmetic is the
 * server's own (lib/payback.ts is a checked copy of src/modules/payback/payback.ts);
 * the server enforces the limit for agents, the panel shows it while typing.
 */

const DEFAULT_TARGETS: Record<PaybackGame, number> = { '1D': 70, '2D': 70, '3D': 70, '4D': 70, KUBERA: 70 };

export interface AdminPrizes {
  digits: Record<string, { win1d: string; win2d: string }>;
  kubera: Record<string, string>;
}

/** Payback targets from the server (admin or agent route by who is signed in). */
export function usePaybackTargets(): Record<PaybackGame, number> {
  return usePaybackInfo().targets;
}

/**
 * Targets, and for agents the admin prizes their customers are paid for 1D, 2D and
 * Kubera (settlement pays those, not the agent table's prize amounts).
 */
export function usePaybackInfo(): { targets: Record<PaybackGame, number>; adminPrizes: AdminPrizes | null } {
  const { identity } = useAuth();
  const result = useApi<{ targets: Record<PaybackGame, number>; adminPrizes?: AdminPrizes }>(
    identity ? (isAgent(identity) ? '/agent/payback/target' : '/admin/payback/target') : null,
    undefined,
    { staleTime: 5 * 60_000, retry: false },
  );
  return {
    targets: result.data?.data.targets ?? DEFAULT_TARGETS,
    adminPrizes: result.data?.data.adminPrizes ?? null,
  };
}

/** Status = icon + label + reserved status colour (never colour alone). */
const VIEW: Record<PaybackStatus, { icon: ReactNode; color: string; bg: string; text: (t: number) => string }> = {
  above: {
    icon: <ExclamationCircleFilled />,
    color: STATUS.critical,
    bg: '#fdeaea',
    text: (t) => `above the ${t}% limit`,
  },
  on_target: { icon: <CheckCircleFilled />, color: STATUS.good, bg: '#e8f6e8', text: () => 'on target' },
  below: { icon: <InfoCircleFilled />, color: STATUS.neutral, bg: '#f1f5f9', text: (t) => `under ${t}%` },
};

/** "76.9% · above the 70% limit" — share of sales the game pays back on average. */
export function PaybackBadge(props: {
  game: PaybackGame;
  price: unknown;
  prizes: unknown[];
  target: number;
  compact?: boolean;
}) {
  const percent = paybackPercent(props.game, props.price, props.prizes);
  const status = paybackStatus(percent, props.target);
  if (percent === null || !status) return <span className="muted">—</span>;
  const view = VIEW[status];
  return (
    <Tooltip
      title={`On average this game pays back ${percent}% of what customers spend on it as winnings (limit ${props.target}%).`}
    >
      <span
        className="status-badge"
        style={{ ['--status' as string]: view.color, ['--status-bg' as string]: view.bg }}
        aria-label={`Payback ${percent}%, ${view.text(props.target)}`}
      >
        {view.icon}
        <span className="tabular">{percent}%</span>
        {props.compact ? null : <span className="muted">· {view.text(props.target)}</span>}
      </span>
    </Tooltip>
  );
}

/** Sets the prizes that bring the game to the target (same ticket price), shown only when above it. */
export function FitToTargetButton(props: {
  game: PaybackGame;
  price: unknown;
  prizes: unknown[];
  target: number;
  onApply: (prizes: string[]) => void;
}) {
  const percent = paybackPercent(props.game, props.price, props.prizes);
  if (percent === null || percent <= props.target) return null;
  const next = suggestedPrizes(props.game, props.price, props.prizes, props.target);
  if (!next) return null;
  return (
    <Tooltip title={`Prizes ${next.map((p) => `₹${Number(p).toLocaleString('en-IN')}`).join(' / ')}`}>
      <Button size="small" type="link" style={{ paddingInline: 0 }} onClick={() => props.onApply(next)}>
        Fit to {props.target}%
      </Button>
    </Tooltip>
  );
}

/** For games paid at the admin prize: sets the lowest ticket price that keeps payback at the target. */
export function MinimumPriceButton(props: {
  game: PaybackGame;
  price: unknown;
  prizes: unknown[];
  target: number;
  onApply: (price: string) => void;
}) {
  const percent = paybackPercent(props.game, props.price, props.prizes);
  if (percent === null || percent <= props.target) return null;
  const next = minimumPrice(props.game, props.prizes, props.target);
  if (!next) return null;
  const prize = Number(props.prizes[0]).toLocaleString('en-IN');
  return (
    <Tooltip
      title={`Your customers are paid the admin prize (₹${prize}); a ticket price of ₹${next} keeps payback within ${props.target}%`}
    >
      <Button size="small" type="link" style={{ paddingInline: 0 }} onClick={() => props.onApply(next)}>
        Set price ₹{next}
      </Button>
    </Tooltip>
  );
}
