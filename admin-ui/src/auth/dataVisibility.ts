import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { api } from '../api/client';
import type { Identity } from './identity';

/**
 * Super admin "Sign-off": while the data is hidden every other panel user and every
 * agent sees a notice instead of the screens (the server answers their data requests
 * with HTTP 423 DATA_HIDDEN). Polled so a change reaches open panels within seconds;
 * a 423 on any request re-reads it at once (main.tsx).
 */

export interface DataVisibility {
  hidden: boolean;
  /** true only for the super admin */
  canChange: boolean;
  updatedAt: string | null;
}

export const DATA_VISIBILITY_KEY = ['data-visibility'] as const;
const POLL_MS = 15_000;

export function useDataVisibility(identity: Identity | null) {
  const queryClient = useQueryClient();
  const path = identity?.type === 'agent' ? '/agent/data-visibility' : '/admin/data-visibility';
  const query = useQuery({
    queryKey: DATA_VISIBILITY_KEY,
    queryFn: async () => (await api<DataVisibility>(path)).data,
    enabled: !!identity,
    staleTime: 0,
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: true,
  });

  // data shown again: reload the screens that were refused while it was hidden
  const wasHidden = useRef(false);
  const hidden = query.data?.hidden ?? false;
  useEffect(() => {
    if (wasHidden.current && !hidden) {
      void queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== DATA_VISIBILITY_KEY[0] });
    }
    wasHidden.current = hidden;
  }, [hidden, queryClient]);

  const change = useMutation({
    mutationFn: async (next: boolean) =>
      (await api<DataVisibility>('/admin/data-visibility', { method: 'PUT', body: { hidden: next } })).data,
    onSuccess: (data) => queryClient.setQueryData(DATA_VISIBILITY_KEY, data),
  });

  return { visibility: query.data, change };
}
