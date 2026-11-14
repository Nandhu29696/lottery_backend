import type { z } from 'zod';
import { validationFailed } from './errors.js';

/** Parses `input` with `schema`; throws a 422 VALIDATION_FAILED AppError on failure. */
export function validate<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw validationFailed(
      result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    );
  }
  return result.data;
}
