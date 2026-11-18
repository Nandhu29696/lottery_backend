import type { FormInstance } from 'antd';
import { ApiError } from '../api/client';

/** Field errors of a 422 response in the shape antd's form.setFields() expects. */
export function fieldErrorsFor(error: unknown): { name: string[]; errors: string[] }[] {
  if (!(error instanceof ApiError)) return [];
  return error.fieldErrors.map((d) => ({ name: d.path.split('.'), errors: [d.message] }));
}

/** One line for a toast: the server's message (codes are for code, messages for people). */
export function messageOf(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 429) return 'Too many attempts — please wait a moment and try again.';
    if (error.status === 0 || error.code === 'NETWORK') return 'No connection to the server.';
    return error.message;
  }
  if (error instanceof TypeError) return 'No connection to the server.';
  return 'Something went wrong.';
}

export const requestIdOf = (error: unknown) => (error instanceof ApiError ? error.requestId : undefined);

/** Puts a 422 response's field errors on the form; returns whether there were any. */
export function applyFieldErrors<T>(form: FormInstance<T>, error: unknown): boolean {
  const fields = fieldErrorsFor(error);
  if (fields.length) form.setFields(fields as Parameters<FormInstance<T>['setFields']>[0]);
  return fields.length > 0;
}
