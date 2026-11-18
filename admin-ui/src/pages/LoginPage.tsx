import { LockOutlined, SafetyCertificateOutlined, UserOutlined } from '@ant-design/icons';
import { Alert, Button, Form, Input } from 'antd';
import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { ApiError } from '../api/client';
import { useAuth, type EndReason } from '../auth/AuthProvider';
import { BrandMark } from '../components/BrandMark';
import { messageOf } from '../lib/errors';

const ENDED: Record<EndReason, string | null> = {
  logout: null,
  expired: 'Your session has ended. Please sign in again.',
  idle: 'You were signed out after a period of inactivity.',
};

const HIGHLIGHTS = [
  { title: 'Draws & results', text: 'Bidding, holds and payouts' },
  { title: 'Money', text: 'Deposits, withdrawals, approvals' },
  { title: 'Audit trail', text: 'Every change is recorded' },
];

/** One sign-in for admins, staff (manager, finance …) and agents. */
export function LoginPage() {
  const { status, login, endReason } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const next = params.get('next');
  const target = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
  if (status === 'signed-in') return <Navigate to={target} replace />;

  const submit = async (values: { username: string; password: string }) => {
    setBusy(true);
    setError(null);
    try {
      const identity = await login(values.username.trim(), values.password);
      navigate(identity.mustChangePassword ? '/account/password' : target, { replace: true });
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === 'INVALID_CREDENTIALS' ? 'Wrong username or password.' : messageOf(e),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-shell">
      <main className="login-form-side">
        <div className="flex items-center gap-2.5">
          <BrandMark size={34} />
          <div>
            <div className="text-[15px] font-semibold tracking-tight text-slate-900">Chakrayudha</div>
            <div className="text-xs text-slate-500">Operations console</div>
          </div>
        </div>

        <div className="login-card">
          <h1 className="login-title">Welcome back</h1>
          <p className="mb-7 text-sm text-slate-500">Sign in with the username and password you were given.</p>
          {endReason && ENDED[endReason] ? (
            <Alert type="info" showIcon title={ENDED[endReason]} style={{ marginBottom: 16 }} />
          ) : null}
          {error ? <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} /> : null}
          <Form layout="vertical" onFinish={submit} requiredMark={false} disabled={status === 'loading'} size="large">
            <Form.Item name="username" label="Username" rules={[{ required: true, message: 'Enter your username' }]}>
              <Input prefix={<UserOutlined className="muted" />} autoComplete="username" autoFocus />
            </Form.Item>
            <Form.Item name="password" label="Password" rules={[{ required: true, message: 'Enter your password' }]}>
              <Input.Password prefix={<LockOutlined className="muted" />} autoComplete="current-password" />
            </Form.Item>
            <Button type="primary" htmlType="submit" block loading={busy} style={{ height: 44, marginTop: 4 }}>
              Sign in
            </Button>
          </Form>
          <p className="mt-6 text-xs text-slate-500">Forgot your password? Ask the super admin to reset it.</p>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <SafetyCertificateOutlined />
          Authorised staff and agents only. Every action is recorded.
        </div>
      </main>

      <aside className="login-art" aria-hidden="true">
        <div className="login-art-wheel">
          <BrandMark size={460} variant="wheel" />
        </div>
        <p className="login-quote">Run every draw, payout and approval from one calm, secure workspace.</p>
        <div className="login-stats">
          {HIGHLIGHTS.map((h) => (
            <div key={h.title} className="login-stat">
              <b>{h.title}</b>
              <span>{h.text}</span>
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}
