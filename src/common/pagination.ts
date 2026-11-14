import { z } from 'zod';

export const MAX_PAGE_SIZE = 100;

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(20),
});

export type Pagination = z.infer<typeof paginationQuery>;

export function toOffset({ page, limit }: Pagination): { offset: number; limit: number } {
  return { offset: (page - 1) * limit, limit };
}

export function pageMeta({ page, limit }: Pagination, total: number) {
  return { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}
