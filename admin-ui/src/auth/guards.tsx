import { Flex, Spin } from 'antd';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { NoAccessPage } from '../pages/StatusPages';
import { useAuth } from './AuthProvider';
import { can, type Access } from './identity';

/** Pages behind sign-in. A first password must be changed before anything else. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, identity } = useAuth();
  const location = useLocation();
  if (status === 'loading') {
    return (
      <Flex justify="center" align="center" style={{ minHeight: '100vh' }}>
        <Spin size="large" />
      </Flex>
    );
  }
  if (status === 'signed-out' || !identity) {
    const next = location.pathname + location.search;
    return <Navigate to={`/login${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`} replace />;
  }
  if (identity.mustChangePassword && location.pathname !== '/account/password') {
    return <Navigate to="/account/password" replace />;
  }
  return <>{children}</>;
}

/** A page opened by URL without the permission shows "No access" (the server refuses it anyway). */
export function RequireAccess({ access, children }: { access: Access; children: ReactNode }) {
  const { identity } = useAuth();
  return can(identity, access) ? <>{children}</> : <NoAccessPage />;
}
