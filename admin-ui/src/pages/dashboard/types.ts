/** Shapes of GET /admin/dashboard and GET /agent/dashboard (phase A4). */

export interface TrendPoint {
  date: string;
  digitsTickets: number;
  kuberaTickets: number;
  digitsSales?: string;
  kuberaSales?: string;
  winnings?: string;
}

export interface Trend {
  from: string;
  to: string;
  points: TrendPoint[];
}

export type DrawStatus = 'upcoming' | 'open' | 'closed' | 'awaiting_result' | 'declared';

export interface TodayDraw {
  kind: 'digits' | 'kubera';
  drawId: number;
  lottery: string | null;
  startTime: string;
  endTime: string;
  drawTime: string;
  status: DrawStatus;
  tickets: number;
  sales?: string;
}

export interface AdminDashboard {
  /** India date the "today" figures are for (YYYY-MM-DD) */
  date?: string;
  operations?: {
    customers: number;
    digitDraws: { today: number; awaitingResult: number };
    kuberaDraws: { today: number; awaitingResult: number };
    unreadSupportRequests: number;
    today: { tickets: { digits: number; kubera: number } };
    drawsToday: TodayDraw[];
  };
  finance?: {
    ticketSalesToday: string;
    adminEarned: string;
    pendingDeposits: { count: number; amount: string };
    /** requests nobody decided before they expired */
    expiredDeposits?: number;
    pendingWithdrawals: { count: number; amount: string };
    today: {
      tickets: { digits: number; kubera: number };
      sales: { digits: string; kubera: string };
      winnings: string;
    };
    commissionPayable: string;
  };
  approvals?: {
    pending: number;
    latest: {
      id: number;
      type: string;
      entity: { type: string; id: string | null } | null;
      reason: string | null;
      requestedBy: { type: string; id: number };
      requestedAt: string;
    }[];
  };
  trend?: Trend;
  /** owner 2026-12-14: customers with no activity for more than `days` days */
  inactiveCustomers?: {
    days: number;
    count: number;
    latest: {
      id: number;
      name: string;
      mobile: string;
      agentName: string | null;
      lastActivityAt: string | null;
      lastActivity: string | null;
      daysInactive: number | null;
    }[];
  };
}

export interface AgentDashboard {
  name: string | null;
  /** owner 2026-12-11: the code customers type when they sign up */
  referralCode: string | null;
  customers: number;
  commissionBalance: string;
  totalSales: string;
  paidOut: string;
  trend: Trend;
  /** owner 2026-12-13: customers linked to the agent this week / month (recorded from `since`) */
  newCustomers: { week: number; month: number; weekFrom: string; monthFrom: string; since: string | null };
  /** owner 2026-12-13: commission per draw in the dashboard period, newest first */
  commissionByDraw: AgentDrawCommission[];
}

export interface AgentDrawCommission {
  kind: 'digits' | 'kubera';
  drawId: number;
  drawDate: string | null;
  drawTime: string | null;
  lottery: string | null;
  tickets: number;
  sales: string;
  ticketCommission: string;
  winCommission: string;
  commission: string;
}
