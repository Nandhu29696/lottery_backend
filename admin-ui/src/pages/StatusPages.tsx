import { Button, Result } from 'antd';
import { useNavigate } from 'react-router';

export function NoAccessPage() {
  const navigate = useNavigate();
  return (
    <Result
      status="403"
      title="No access"
      subTitle="Your roles do not include this page. Ask the super admin if you need it."
      extra={<Button onClick={() => navigate('/')}>Go to the dashboard</Button>}
    />
  );
}

export function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <Result
      status="404"
      title="Page not found"
      subTitle="This address does not exist in the panel."
      extra={<Button onClick={() => navigate('/')}>Go to the dashboard</Button>}
    />
  );
}
