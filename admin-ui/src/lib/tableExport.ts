import type { TableColumnsType } from 'antd';
import { Fragment, isValidElement, type ReactElement, type ReactNode } from 'react';
import { api, type RequestOptions } from '../api/client';
import type { Cell } from './xlsx';

/**
 * Owner 2026-12-10: a page's table as spreadsheet rows — the same columns and the same text
 * as on screen (columns without a heading, such as the row buttons, are left out). Amounts
 * and counts become numbers; numbers with a leading zero (046) and phone numbers stay text.
 */

type Part = { text: string; element: boolean };
const join = (parts: Part[]) =>
  parts.reduce((out, p, i) => out + (i > 0 && p.element && parts[i - 1]!.element && p.text ? ' ' : '') + p.text, '');

let renderMarkup: ((element: ReactElement) => string) | undefined;
/** Loads the HTML renderer used for cells drawn by components without text children. */
export async function prepareExport(): Promise<void> {
  if (!renderMarkup) renderMarkup = (await import('react-dom/server')).renderToStaticMarkup;
}

function domText(node: Node): Part {
  if (node.nodeType === Node.TEXT_NODE) return { text: node.textContent ?? '', element: false };
  if (!(node instanceof Element)) return { text: '', element: false };
  if (node.tagName === 'INPUT') return { text: (node as HTMLInputElement).getAttribute('value') ?? '', element: true };
  if (node.tagName === 'BR') return { text: ' ', element: false };
  return { text: join([...node.childNodes].map(domText)), element: true };
}

function markupText(html: string): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  return join([...template.content.childNodes].map(domText));
}

function part(node: ReactNode): Part {
  if (node === null || node === undefined || typeof node === 'boolean') return { text: '', element: false };
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'bigint')
    return { text: String(node), element: false };
  if (Array.isArray(node)) return { text: join(node.map(part)), element: true };
  if (!isValidElement(node)) return { text: '', element: false };
  const props = node.props as { children?: ReactNode; value?: unknown };
  if (node.type === Fragment) return part(props.children);
  if (typeof node.type === 'string') {
    if (node.type === 'br') return { text: ' ', element: false };
    if (node.type === 'input') return { text: String(props.value ?? ''), element: true };
    return { text: part(props.children).text, element: true };
  }
  // a component (Tag, Tooltip, …): its text children when it has them, else its HTML
  const children = part(props.children);
  if (children.text.trim() || !renderMarkup) return { text: children.text, element: true };
  try {
    return { text: markupText(renderMarkup(node)), element: true };
  } catch {
    return { text: children.text, element: true };
  }
}

/** The text a cell shows. */
export function nodeText(node: ReactNode): string {
  return part(node).text.replace(/\s+/g, ' ').trim();
}

const NUMBER = /^(-)?\s*₹?\s*(-)?\s*(\d{1,3}(?:,\d{2,3})+|\d+)(\.\d+)?$/;
/**
 * "₹1,234.50" → 1234.50 (shown with 2 decimals), "1,575" → 1575; "046", "#3180",
 * "9876543210", "12%" stay text; "—" (nothing) is an empty cell.
 */
export function toCell(text: string): Cell {
  if (!text || /^[—–-]$/.test(text)) return null;
  const m = NUMBER.exec(text);
  if (!m) return text;
  const digits = m[3]!;
  if (/^0\d/.test(digits)) return text; // leading zero: a lottery number or code
  if (!digits.includes(',') && !m[4] && !text.includes('₹') && digits.length >= 10) return text; // phone / id
  const value = Number(`${m[1] || m[2] ? '-' : ''}${digits.replace(/,/g, '')}${m[4] ?? ''}`);
  if (!Number.isFinite(value)) return text;
  return text.includes('₹') || m[4]?.length === 3 ? { value, money: true } : value;
}

/** A column that has numbers with a leading zero (lottery numbers 05, 046) stays text throughout. */
function keepCodesAsText(rows: Cell[][], texts: string[][]) {
  const width = rows[0]?.length ?? 0;
  for (let c = 0; c < width; c++) {
    if (!texts.some((r) => /^0\d+$/.test(r[c]!))) continue;
    rows.forEach((r, i) => {
      if (r[c] !== null && typeof r[c] !== 'string') r[c] = texts[i]![c]!;
    });
  }
}

type AnyColumn = {
  title?: ReactNode | ((props: never) => ReactNode);
  dataIndex?: string | number | readonly (string | number)[];
  render?: (value: unknown, record: never, index: number) => ReactNode | { children?: ReactNode };
  children?: AnyColumn[];
  hidden?: boolean;
};

function leaves(columns: readonly AnyColumn[], prefix = ''): { title: string; column: AnyColumn }[] {
  return columns.flatMap((c) => {
    if (c.hidden) return [];
    const title = typeof c.title === 'function' ? '' : nodeText(c.title as ReactNode);
    const name = prefix && title ? `${prefix} · ${title}` : prefix || title;
    if (c.children?.length) return leaves(c.children, name);
    return name ? [{ title: name, column: c }] : [];
  });
}

function valueAt(record: object, dataIndex: AnyColumn['dataIndex']): unknown {
  if (dataIndex === undefined) return undefined;
  const path = Array.isArray(dataIndex) ? dataIndex : [dataIndex as string | number];
  return path.reduce<unknown>(
    (v, key) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[key] : undefined),
    record,
  );
}

/** Header and rows of a table, as the screen shows them. */
export function tableSheet<T extends object>(columns: TableColumnsType<T>, rows: readonly T[]) {
  const cols = leaves(columns as unknown as AnyColumn[]);
  const texts = rows.map((record, index) =>
    cols.map(({ column }) => {
      const value = valueAt(record, column.dataIndex);
      let shown: unknown = column.render ? column.render(value, record as never, index) : value;
      if (shown && typeof shown === 'object' && !isValidElement(shown) && !Array.isArray(shown) && 'children' in shown)
        shown = (shown as { children?: ReactNode }).children;
      return nodeText(shown as ReactNode);
    }),
  );
  const cells = texts.map((r) => r.map(toCell));
  keepCodesAsText(cells, texts);
  return { header: cols.map((c) => c.title), rows: cells };
}

export interface ExportSource {
  /** list endpoint read page by page (`?page=&limit=`, `meta.total`) */
  path: string;
  query?: RequestOptions['query'];
  /** pick the rows when the list is wrapped (e.g. data.rows) */
  /** 'rows': the list comes as { rows, totals } */
  select?: ((data: unknown) => unknown[]) | 'rows';
}

export const EXPORT_MAX_ROWS = 50_000;

/** Every row of a paged list with the page's filters (up to EXPORT_MAX_ROWS). */
export async function fetchAllRows<T>(source: ExportSource): Promise<{ rows: T[]; truncated: boolean }> {
  const limit = 100;
  const rows: T[] = [];
  for (let page = 1; rows.length < EXPORT_MAX_ROWS; page++) {
    const result = await api<unknown>(source.path, { query: { ...source.query, page, limit } });
    const pick = source.select === 'rows' ? (d: unknown) => (d as { rows: unknown[] }).rows : source.select;
    const batch = (pick ? pick(result.data) : result.data) as T[];
    rows.push(...batch);
    const total = result.meta?.total as number | undefined;
    if (batch.length < limit || (total !== undefined && rows.length >= total)) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}

/** "Commission report 2026-12-10 1430.xlsx" — the page title when no name is given. */
export function exportFileName(name?: string): string {
  const title =
    name ?? document.querySelector('.app-header-title')?.textContent?.trim() ?? document.title.split('·')[0]!.trim();
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `${(title || 'Report').replace(/[\\/:*?"<>|]+/g, ' ').trim()} ${stamp}.xlsx`;
}
