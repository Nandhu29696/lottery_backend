import { ToolOutlined } from '@ant-design/icons';
import { Result } from 'antd';
import type { Screen } from '../navigation/menu';

/** Screens that later plan phases build: the menu and access already work (the title is in the top bar). */
export function PlaceholderPage({ screen }: { screen: Screen }) {
  return (
    <div className="panel-card" style={{ padding: '24px 16px' }}>
      <Result
        icon={<ToolOutlined style={{ color: '#4f46e5' }} />}
        title={screen.summary}
        subTitle={`This screen is built in phase ${screen.phase} of the admin panel plan.`}
      />
    </div>
  );
}
