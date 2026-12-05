import {
  AccountBookOutlined,
  AppstoreOutlined,
  AuditOutlined,
  BankOutlined,
  BellOutlined,
  BlockOutlined,
  CalendarOutlined,
  ClockCircleOutlined,
  CreditCardOutlined,
  CrownOutlined,
  CustomerServiceOutlined,
  DownOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  FileTextOutlined,
  FundOutlined,
  HistoryOutlined,
  HomeOutlined,
  IdcardOutlined,
  KeyOutlined,
  LockOutlined,
  LogoutOutlined,
  MenuOutlined,
  PercentageOutlined,
  PictureOutlined,
  PieChartOutlined,
  ProfileOutlined,
  QrcodeOutlined,
  SafetyCertificateOutlined,
  ScheduleOutlined,
  CheckSquareOutlined,
  MailOutlined,
  InteractionOutlined,
  ShopOutlined,
  EnvironmentOutlined,
  BarChartOutlined,
  SendOutlined,
  StarOutlined,
  SwapOutlined,
  TagsOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  TrophyOutlined,
  UserOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import { Button, Drawer, Dropdown, Result, Tag, Tooltip, type MenuProps } from 'antd';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { useDataVisibility } from '../auth/dataVisibility';
import { useConfirm } from '../components/useConfirm';
import { roleLabel } from '../auth/identity';
import { BrandMark } from '../components/BrandMark';
import { menuFor, screenFor, type MenuGroup } from '../navigation/menu';

/** One icon per screen (the sidebar lists every screen, grouped in sections). */
const SCREEN_ICONS: Record<string, ReactNode> = {
  '/': <HomeOutlined />,
  '/games/categories': <AppstoreOutlined />,
  '/games/types': <BlockOutlined />,
  '/games/price-tables': <TagsOutlined />,
  '/games/kubera-prices': <CrownOutlined />,
  '/draws/templates': <ClockCircleOutlined />,
  '/draws/digits': <CalendarOutlined />,
  '/draws/kubera': <ScheduleOutlined />,
  '/draws/result-sources': <SafetyCertificateOutlined />,
  '/results/digits': <TrophyOutlined />,
  '/results/holds': <LockOutlined />,
  '/results/kubera': <StarOutlined />,
  '/money/deposits': <WalletOutlined />,
  '/money/withdrawals': <BankOutlined />,
  '/money/upi-accounts': <QrcodeOutlined />,
  '/money/transactions': <SwapOutlined />,
  '/money/approvals': <SafetyCertificateOutlined />,
  '/customers': <UserOutlined />,
  '/shops/approvals': <CheckSquareOutlined />,
  '/results/notifications': <MailOutlined />,
  '/reports/kubera-activity': <InteractionOutlined />,
  '/agents': <TeamOutlined />,
  '/agents/commission': <PercentageOutlined />,
  '/agents/payouts': <SendOutlined />,
  '/shops': <ShopOutlined />,
  '/shops/regions': <EnvironmentOutlined />,
  '/shops/sales': <BarChartOutlined />,
  '/reports/tickets': <FileTextOutlined />,
  '/reports/history': <HistoryOutlined />,
  '/reports/payments': <CreditCardOutlined />,
  '/reports/accounts': <AccountBookOutlined />,
  '/reports/game-wise': <PieChartOutlined />,
  '/reports/payback': <FundOutlined />,
  '/reports/prize-review': <ProfileOutlined />,
  '/content/banners': <PictureOutlined />,
  '/content/notifications': <BellOutlined />,
  '/content/support': <CustomerServiceOutlined />,
  '/system/staff': <IdcardOutlined />,
  '/system/roles': <LockOutlined />,
  '/system/audit-log': <AuditOutlined />,
  '/system/jobs': <ThunderboltOutlined />,
  '/agent/customers': <UserOutlined />,
  '/agent/tickets': <FileTextOutlined />,
  '/agent/buyers': <TeamOutlined />,
  '/agent/transactions': <SwapOutlined />,
  '/agent/prices': <TagsOutlined />,
  '/agent/commission': <PercentageOutlined />,
  '/agent/payouts': <SendOutlined />,
};

/** India time, updated every 30 s (draws run on IST). */
function useIstClock() {
  const format = () =>
    new Intl.DateTimeFormat('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    }).format(new Date());
  const [now, setNow] = useState(format);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(format()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

/**
 * Sections of the sidebar: the dashboard and single-screen groups (Customers) on
 * top, then one headed section per menu group with every screen visible — no
 * folding, so each screen is one click away.
 */
function sectionsOf(groups: MenuGroup[]) {
  const top = groups.filter((g) => g.screens.length === 1 && g.screens[0]!.title === g.title).map((g) => g.screens[0]!);
  const headed = groups.filter((g) => !(g.screens.length === 1 && g.screens[0]!.title === g.title));
  return { top, headed };
}

function Nav({ groups, onNavigate }: { groups: MenuGroup[]; onNavigate?: () => void }) {
  const { top, headed } = sectionsOf(groups);
  const item = (path: string, title: string) => (
    <NavLink
      key={path}
      to={path}
      end
      onClick={onNavigate}
      data-nav-item={path}
      className={({ isActive }) => `nav-item${isActive ? ' is-active' : ''}`}
    >
      {SCREEN_ICONS[path] ?? <AppstoreOutlined />}
      <span className="truncate">{title}</span>
    </NavLink>
  );
  return (
    <nav className="nav" aria-label="Main">
      <div className="nav-section">
        {item('/', 'Dashboard')}
        {top.map((s) => item(s.path, s.title))}
      </div>
      {headed.map((group) => (
        <div key={group.key} className="nav-section" data-nav-section={group.title}>
          <div className="nav-heading">{group.title}</div>
          <div className="flex flex-col gap-0.5">{group.screens.map((s) => item(s.path, s.title))}</div>
        </div>
      ))}
    </nav>
  );
}

function Brand({ agent }: { agent: boolean }) {
  return (
    <div className="app-brand">
      <BrandMark size={32} />
      <div className="min-w-0">
        <div className="app-brand-name">Chakrayudha</div>
        <div className="app-brand-sub">{agent ? 'Agent workspace' : 'Operations console'}</div>
      </div>
    </div>
  );
}

/** Signed-in frame: sidebar with the screens of the person's permissions, top bar with place and account. */
export function AppLayout() {
  const { identity, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const clock = useIstClock();
  const [menuOpen, setMenuOpen] = useState(false);
  const { visibility, change } = useDataVisibility(identity);
  const confirm = useConfirm();

  const groups = useMemo(() => menuFor(identity), [identity]);
  const screen = location.pathname === '/' ? null : screenFor(location.pathname);
  const group = groups.find((g) => g.screens.some((s) => s.path === location.pathname));
  const isDashboard = location.pathname === '/';
  const pageTitle = isDashboard ? 'Dashboard' : (screen?.title ?? '');

  useEffect(() => {
    document.title = pageTitle ? `${pageTitle} · Chakrayudha` : 'Chakrayudha';
  }, [pageTitle]);

  if (!identity) return null;
  const agent = identity.type === 'agent';
  const hidden = visibility?.hidden ?? false;
  // everyone, the super admin too, sees a notice instead of the screens while the data is hidden
  const blocked = hidden;
  const toggleData = () =>
    confirm({
      title: hidden ? 'Show the data again?' : 'Sign-off: hide all data?',
      content: hidden
        ? 'You, staff and agents will see the screens and data again.'
        : 'All screens show "Data is hidden" instead of data, for you, every other admin-panel user and every agent, until you press Show data. The customer app and the shop app are not affected.',
      okText: hidden ? 'Show data' : 'Hide data',
      danger: !hidden,
      action: async () => {
        await change.mutateAsync(!hidden);
      },
      done: hidden ? 'Data is visible again' : 'Data hidden from everyone',
    });
  const userMenu: MenuProps['items'] = [
    {
      key: 'who',
      disabled: true,
      label: (
        <div style={{ lineHeight: 1.35, padding: '2px 0' }}>
          <div style={{ fontWeight: 600, color: '#0f172a' }}>{identity.name}</div>
          <div style={{ fontSize: 12, color: '#64748b' }}>{roleLabel(identity)}</div>
        </div>
      ),
    },
    { type: 'divider' },
    { key: 'password', icon: <KeyOutlined />, label: 'Change password', onClick: () => navigate('/account/password') },
    { key: 'logout', icon: <LogoutOutlined />, label: 'Sign out', danger: true, onClick: () => void logout() },
  ];

  return (
    <div className="min-h-screen">
      <aside className="app-sidebar is-desktop">
        <Brand agent={agent} />
        <Nav groups={groups} />
        <div className="app-sidebar-foot">Times are India Standard Time (IST)</div>
      </aside>

      <Drawer
        placement="left"
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        size={280}
        closable={false}
        styles={{ body: { padding: 0, display: 'flex', flexDirection: 'column' } }}
      >
        <Brand agent={agent} />
        <Nav groups={groups} onNavigate={() => setMenuOpen(false)} />
      </Drawer>

      <div className="app-main">
        <header className="app-header">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              className="lg:hidden!"
              type="text"
              icon={<MenuOutlined />}
              aria-label="Open the menu"
              onClick={() => setMenuOpen(true)}
            />
            <div className="crumbs" aria-label="You are here">
              {group && !(group.screens.length === 1 && group.screens[0]!.title === group.title) ? (
                <>
                  <span className="hidden truncate sm:inline">{group.title}</span>
                  <span className="crumbs-sep hidden sm:inline">/</span>
                </>
              ) : null}
              <b>{pageTitle}</b>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="app-clock" title="India Standard Time">
              <span className="live-dot" aria-hidden="true" />
              {clock} IST
            </span>
            {visibility?.canChange ? (
              <>
                {hidden ? (
                  <Tag color="red" className="hidden! md:inline-flex!" data-testid="data-hidden-tag">
                    Data hidden
                  </Tag>
                ) : null}
                <Tooltip
                  title={
                    hidden ? 'Data is hidden from everyone: show it again' : 'Hide all data from everyone, you included'
                  }
                >
                  <Button
                    data-testid="signoff-button"
                    danger={!hidden}
                    type={hidden ? 'primary' : 'default'}
                    icon={hidden ? <EyeOutlined /> : <EyeInvisibleOutlined />}
                    onClick={toggleData}
                    loading={change.isPending}
                  >
                    <span className="hidden sm:inline">{hidden ? 'Show data' : 'Sign-off'}</span>
                  </Button>
                </Tooltip>
              </>
            ) : null}
            <Dropdown menu={{ items: userMenu }} placement="bottomRight" trigger={['click']}>
              <button type="button" className="user-button" aria-label="Account menu">
                <span className="avatar">{initials(identity.name) || <UserOutlined />}</span>
                <span className="hidden text-left leading-tight md:block">
                  <span className="block text-[13px] font-semibold text-slate-900">{identity.name}</span>
                  <span className="block text-xs text-slate-500">{roleLabel(identity)}</span>
                </span>
                <DownOutlined className="hidden text-[10px] text-slate-400 md:block" />
              </button>
            </Dropdown>
          </div>
        </header>

        <main className="app-content">
          {blocked ? (
            <Result
              data-testid="data-hidden-notice"
              icon={<EyeInvisibleOutlined />}
              title="Data is hidden by the super admin"
              subTitle={
                visibility?.canChange
                  ? 'Sign-off is on. Press Show data at the top to see the screens again.'
                  : 'Your screens will come back here as soon as the super admin shows the data again.'
              }
            />
          ) : (
            <>
              {isDashboard ? null : (
                <div className="page-title-block">
                  <h1 className="app-header-title">{pageTitle}</h1>
                </div>
              )}
              <Outlet />
            </>
          )}
        </main>
      </div>
    </div>
  );
}
