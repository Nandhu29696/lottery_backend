import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query';
import { App } from 'antd';
import { api, type ApiResult, type RequestOptions } from './client';
import { messageOf } from '../lib/errors';

/** GET /api/v1{path} as a cached query; the key contains the path, so mutations can refresh it. */
export function useApi<T>(
  path: string | null,
  query?: RequestOptions['query'],
  options: Partial<UseQueryOptions<ApiResult<T>>> = {},
) {
  return useQuery<ApiResult<T>>({
    queryKey: ['api', path, query ?? {}],
    queryFn: () => api<T>(path!, { query }),
    enabled: path !== null && options.enabled !== false,
    ...options,
  });
}

/**
 * A change (POST / PUT / PATCH / DELETE). On success it refreshes every cached
 * list whose path starts with one of `refresh` and shows `done`; HTTP 202 is
 * reported as "sent for approval". Errors are shown unless the caller handles them.
 */
export function useApiMutation<V>(
  request: (vars: V) => Promise<ApiResult<unknown>>,
  options: { refresh: string[]; done?: string | ((result: ApiResult<unknown>) => string); quiet?: boolean },
) {
  const client = useQueryClient();
  const { message } = App.useApp();
  return useMutation({
    mutationFn: request,
    onSuccess: async (result) => {
      await client.invalidateQueries({
        predicate: (q) =>
          q.queryKey.some((part) => typeof part === 'string' && options.refresh.some((p) => part.startsWith(p))),
      });
      if (result.status === 202) message.info('Sent to the super admin for approval');
      else if (options.done) message.success(typeof options.done === 'function' ? options.done(result) : options.done);
    },
    onError: (error) => {
      if (!options.quiet) message.error(messageOf(error));
    },
  });
}

export const post = (path: string, body?: unknown) => api(path, { method: 'POST', body });
export const put = (path: string, body?: unknown) => api(path, { method: 'PUT', body });
export const patch = (path: string, body?: unknown) => api(path, { method: 'PATCH', body });
export const del = (path: string) => api(path, { method: 'DELETE' });
