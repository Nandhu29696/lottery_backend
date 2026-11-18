import { z } from 'zod';
export const MAX_PAGE_SIZE = 100;
export const paginationQuery = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(20),
});
export function toOffset({ page, limit }) {
    return { offset: (page - 1) * limit, limit };
}
export function pageMeta({ page, limit }, total) {
    return { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}
//# sourceMappingURL=pagination.js.map