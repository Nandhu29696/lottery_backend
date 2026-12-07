import { Tabs } from 'antd';
import { useSearchParams } from 'react-router';
import { useAuth } from '../../auth/AuthProvider';
import { can } from '../../auth/identity';
import { DrawsPage } from './DrawsPage';
import { DrawTemplatesPage } from './DrawTemplatesPage';

/**
 * Digit draws, one sidebar entry (owner 2026-12-08): the draws of each date and,
 * for people who manage the schedule, the daily draw times they are created from
 * (PHP "Digit Games" and "Set Date & Time"). ?tab=times opens the draw times.
 */
export function DigitDrawsPage() {
  const { identity } = useAuth();
  const [params, setParams] = useSearchParams();
  if (!can(identity, ['schedule.manage'])) return <DrawsPage kind="digits" />;
  const tab = params.get('tab') === 'times' ? 'times' : 'draws';
  return (
    <Tabs
      destroyOnHidden
      activeKey={tab}
      onChange={(key) => setParams(key === 'times' ? { tab: 'times' } : {}, { replace: true })}
      items={[
        { key: 'draws', label: 'Draws', children: <DrawsPage kind="digits" /> },
        { key: 'times', label: 'Draw times (daily schedule)', children: <DrawTemplatesPage /> },
      ]}
    />
  );
}
