import { FileExcelOutlined } from '@ant-design/icons';
import { App, Button, Table as AntTable, type TableColumnsType, type TableProps } from 'antd';
import { useState } from 'react';
import { messageOf } from '../lib/errors';
import { exportFileName, fetchAllRows, prepareExport, tableSheet, type ExportSource } from '../lib/tableExport';
import { saveBlob, xlsxBlob } from '../lib/xlsx';

/**
 * Owner 2026-12-10: every page can download its data as an Excel file. The file has the
 * table's columns as on screen and every row that matches the page's filters — all pages
 * of the list, not only the page shown.
 */
export function ExcelButton<T extends object>(props: {
  columns: TableColumnsType<T>;
  /** the rows held in the browser (tables that have all their rows) */
  rows?: readonly T[];
  /** or the list endpoint to read every page of */
  source?: ExportSource;
  /** file name (default: the page title) */
  name?: string;
}) {
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await prepareExport();
      let rows: readonly T[] = props.rows ?? [];
      if (props.source) {
        const all = await fetchAllRows<T>(props.source);
        rows = all.rows;
        if (all.truncated)
          message.warning(`Only the first ${rows.length} rows were saved; narrow the filters for the rest`);
      }
      if (!rows.length) {
        message.info('Nothing to download');
        return;
      }
      const sheet = tableSheet(props.columns, rows);
      const fileName = exportFileName(props.name);
      saveBlob(xlsxBlob(fileName.replace(/ \d{4}-\d{2}-\d{2} \d{4}\.xlsx$/, ''), sheet.header, sheet.rows), fileName);
    } catch (e) {
      message.error(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button size="small" icon={<FileExcelOutlined />} loading={busy} onClick={() => void run()}>
      Excel
    </Button>
  );
}

export interface TableExport {
  /** file name (default: the page title) */
  name?: string;
  /** a table paged by the server: the list endpoint and the page's filters */
  source?: ExportSource;
  /** no Excel button (a table inside a form, …) */
  off?: boolean;
}

/** antd Table with an Excel download button above it (same props, plus `excel`). */
export function Table<T extends object>({ excel, ...props }: TableProps<T> & { excel?: TableExport }) {
  if (excel?.off || !props.columns) return <AntTable<T> {...props} />;
  return (
    <>
      <div className="table-export-bar">
        <ExcelButton<T> columns={props.columns} rows={props.dataSource} source={excel?.source} name={excel?.name} />
      </div>
      <AntTable<T> {...props} />
    </>
  );
}
