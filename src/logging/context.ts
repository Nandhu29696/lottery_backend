import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Per-request context. Every log line written while handling a request
 * (HTTP, SQL, activity) carries the same requestId, so one request can be
 * traced across all log files.
 */
export interface RequestContext {
  requestId: string;
  method?: string;
  path?: string;
  ip?: string;
  actorType?: string;
  actorId?: string | number;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithContext<T>(context: RequestContext, fn: () => T): T {
  return storage.run(context, fn);
}

export function getContext(): RequestContext | undefined {
  return storage.getStore();
}

/** Called by the auth middleware once the caller is known. */
export function setActor(actorType: string, actorId: string | number): void {
  const context = storage.getStore();
  if (context) {
    context.actorType = actorType;
    context.actorId = actorId;
  }
}
