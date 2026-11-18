import { validationFailed } from './errors.js';
/** Parses `input` with `schema`; throws a 422 VALIDATION_FAILED AppError on failure. */
export function validate(schema, input) {
    const result = schema.safeParse(input);
    if (!result.success) {
        throw validationFailed(result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })));
    }
    return result.data;
}
//# sourceMappingURL=validate.js.map