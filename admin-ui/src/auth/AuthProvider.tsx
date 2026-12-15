import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, refreshSession, session } from '../api/client';
import { config } from '../config';
import { toIdentity, type Identity } from './identity';

/**
 * Sign-in state of the panel. On load it tries the refresh cookie (so a page reload
 * keeps the user signed in), re-reads the permissions when the tab regains focus
 * (role changes apply without a new login), and signs out after
 * `config.idleMinutes` without mouse / keyboard activity.
 */

type Status = 'loading' | 'signed-out' | 'signed-in';
export type EndReason = 'logout' | 'expired' | 'idle';

interface AuthState {
  status: Status;
  identity: Identity | null;
  /** why the last session ended (shown on the login page) */
  endReason: EndReason | null;
  login(username: string, password: string): Promise<Identity>;
  logout(reason?: EndReason): Promise<void>;
  /** re-reads roles and permissions (after a role change or a password change) */
  reload(): Promise<void>;
  /** after a password change the server returns a new access token */
  acceptToken(accessToken: string): void;
}

const AuthContext = createContext<AuthState | null>(null);

async function fetchIdentity(): Promise<Identity> {
  const { data } = await api<Record<string, unknown>>('/auth/session');
  return toIdentity(data);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [endReason, setEndReason] = useState<EndReason | null>(null);
  const signedIn = useRef(false);
  // owner 2026-12-14: a new sign-in never shows figures cached by the previous session
  const queryClient = useQueryClient();

  const end = useCallback(
    (reason: EndReason) => {
      queryClient.clear();
      session.setToken(null);
      signedIn.current = false;
      setIdentity(null);
      setEndReason(reason);
      setStatus('signed-out');
    },
    [queryClient],
  );

  const logout = useCallback(
    async (reason: EndReason = 'logout') => {
      try {
        await api('/auth/logout', { method: 'POST' });
      } catch {
        // signing out locally is enough when the server cannot be reached
      }
      end(reason);
    },
    [end],
  );

  const reload = useCallback(async () => {
    setIdentity(await fetchIdentity());
  }, []);

  // First load: is there still a session cookie?
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const ok = await refreshSession();
      if (cancelled) return;
      if (!ok) return setStatus('signed-out');
      try {
        const current = await fetchIdentity();
        if (cancelled) return;
        signedIn.current = true;
        setIdentity(current);
        setStatus('signed-in');
      } catch {
        if (!cancelled) setStatus('signed-out');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // The API client reports a session that can no longer be renewed.
  useEffect(() => {
    session.onEnded(() => {
      if (signedIn.current) end('expired');
    });
    return () => session.onEnded(null);
  }, [end]);

  // Fresh permissions when the user comes back to the tab.
  useEffect(() => {
    const onFocus = () => {
      if (signedIn.current && document.visibilityState === 'visible') void reload().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onFocus);
    return () => document.removeEventListener('visibilitychange', onFocus);
  }, [reload]);

  // Inactivity sign-out.
  useEffect(() => {
    if (status !== 'signed-in') return;
    const limit = config.idleMinutes * 60_000;
    let last = Date.now();
    const touch = () => {
      last = Date.now();
    };
    const events = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart'] as const;
    for (const e of events) window.addEventListener(e, touch, { passive: true });
    const timer = window.setInterval(() => {
      if (Date.now() - last > limit) void logout('idle');
    }, 30_000);
    return () => {
      for (const e of events) window.removeEventListener(e, touch);
      window.clearInterval(timer);
    };
  }, [status, logout]);

  const login = useCallback(
    async (username: string, password: string) => {
      const { data } = await api<{ accessToken: string; staff: Record<string, unknown> }>('/auth/staff/login', {
        method: 'POST',
        body: { username, password },
      });
      queryClient.clear();
      session.setToken(data.accessToken);
      const next = toIdentity(data.staff);
      signedIn.current = true;
      setIdentity(next);
      setEndReason(null);
      setStatus('signed-in');
      return next;
    },
    [queryClient],
  );

  const acceptToken = useCallback((accessToken: string) => session.setToken(accessToken), []);

  const value = useMemo<AuthState>(
    () => ({ status, identity, endReason, login, logout, reload, acceptToken }),
    [status, identity, endReason, login, logout, reload, acceptToken],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth outside AuthProvider');
  return value;
}
