import { useState } from 'react';

/**
 * Owner 2026-12-08: every table shows 10 rows first; the page-size list offers
 * 10, 20, 50 and 100.
 */
export const PAGE_SIZE = 10;
export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

const showTotal = (total: number) => `${total} rows`;

/** Paging for a table that holds all its rows in the browser. */
export const clientPaging = {
  defaultPageSize: PAGE_SIZE,
  pageSizeOptions: PAGE_SIZE_OPTIONS,
  showSizeChanger: true,
  hideOnSinglePage: true,
  showTotal,
};

/** Paging for a table whose rows come a page at a time from the server (`?page=&limit=`). */
export function useServerPaging() {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_SIZE);
  return {
    page,
    limit,
    /** back to the first page (after a filter change) */
    reset: () => setPage(1),
    pagination: (total: number) => ({
      current: page,
      pageSize: limit,
      total,
      showSizeChanger: true,
      pageSizeOptions: PAGE_SIZE_OPTIONS,
      showTotal,
      onChange: (nextPage: number, nextLimit: number) => {
        setPage(nextLimit !== limit ? 1 : nextPage);
        setLimit(nextLimit);
      },
    }),
  };
}
