import { useQuery } from '@tanstack/react-query';
import { Table, type TableColumnsType } from 'antd';
import { useState } from 'react';
import { api, type RequestOptions } from '../api/client';
import { ErrorAlert } from './ErrorAlert';
import { ExcelButton } from './ExcelTable';
import { PAGE_SIZE, PAGE_SIZE_OPTIONS } from './paging';

/**
 * A table backed by a paginated /api/v1 list (`?page=&limit=`, `meta.total`).
 * Filters go in `query`; changing them goes back to page 1.
 */
export interface DataTableProps<T> {
  path: string;
  query?: RequestOptions['query'];
  columns: TableColumnsType<T>;
  rowKey: keyof T & string;
  pageSize?: number;
  /** pick the rows when the list is wrapped (e.g. data.rows) */
  select?: (data: unknown) => T[];
  /** shown when the list is empty */
  emptyText?: string;
  /** Excel file name (default: the page title); owner 2026-12-10: every list can be downloaded */
  exportName?: string;
}

export function DataTable<T extends object>({
  path,
  query,
  columns,
  rowKey,
  pageSize = PAGE_SIZE,
  select,
  emptyText,
  exportName,
}: DataTableProps<T>) {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(pageSize);
  const filterKey = JSON.stringify(query ?? {});
  const [lastFilter, setLastFilter] = useState(filterKey);
  if (filterKey !== lastFilter) {
    setLastFilter(filterKey);
    setPage(1);
  }

  const result = useQuery({
    queryKey: ['table', path, filterKey, page, limit],
    queryFn: () => api<unknown>(path, { query: { ...query, page, limit } }),
    placeholderData: (previous) => previous,
  });

  if (result.error) return <ErrorAlert error={result.error} />;
  const rows = result.data ? (select ? select(result.data.data) : (result.data.data as T[])) : [];
  // the untitled last column holds the row's buttons: keep it in view when the table scrolls sideways
  const last = columns[columns.length - 1];
  const shown =
    last && !last.title && !last.fixed ? [...columns.slice(0, -1), { ...last, fixed: 'right' as const }] : columns;
  return (
    <>
      <div className="table-export-bar">
        <ExcelButton<T>
          columns={columns}
          source={{ path, query, select: select as ((data: unknown) => unknown[]) | undefined }}
          name={exportName}
        />
      </div>
      <Table<T>
        rowKey={rowKey}
        columns={shown}
        dataSource={rows}
        loading={result.isFetching}
        size="middle"
        scroll={{ x: 'max-content' }}
        locale={emptyText ? { emptyText } : undefined}
        pagination={{
          current: page,
          pageSize: limit,
          total: result.data?.meta?.total ?? rows.length,
          showSizeChanger: true,
          pageSizeOptions: PAGE_SIZE_OPTIONS,
          showTotal: (total) => `${total} rows`,
          onChange: (nextPage, nextLimit) => {
            setPage(nextLimit !== limit ? 1 : nextPage);
            setLimit(nextLimit);
          },
        }}
      />
    </>
  );
}
