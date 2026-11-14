/**
 * docs/API_REFERENCE.md -> docs/API_REFERENCE.docx (Word).
 * Part of `npm run docs:api`; can also be run alone:  npx tsx scripts/generate-api-docx.ts
 *
 * Understands the Markdown that generate-api-docs.ts writes: #/##/### headings,
 * pipe tables (with <br> and \| escapes), ```json code blocks, "- " lists,
 * paragraphs with `code`, **bold** and [links](#anchor).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  LevelFormat,
  PageBreak,
  PageNumber,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableOfContents,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import JSZip from 'jszip';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Optional arguments: another Markdown file in the same style (for example the UI guide)
//   npx tsx scripts/generate-api-docx.ts docs/UI_INTEGRATION_GUIDE.md
const source = path.resolve(root, process.argv[2] ?? path.join('docs', 'API_REFERENCE.md'));
const target = path.resolve(root, process.argv[3] ?? source.replace(/\.md$/i, '.docx'));
const isReference = path.basename(source) === 'API_REFERENCE.md';
const lines = readFileSync(source, 'utf8').split(/\r?\n/);

// A4 portrait, 2 cm margins -> text width 9638 DXA
const PAGE = { width: 11906, height: 16838, margin: 1134 };
const TEXT_WIDTH = PAGE.width - 2 * PAGE.margin;
const FONT = 'Arial';
const MONO = 'Consolas';
const COLORS = { accent: '1F4E79', headerFill: 'DCE6F1', codeFill: 'F3F4F6', border: 'BFBFBF', muted: '595959' };

// ---------------------------------------------------------------------------
// Inline Markdown: `code`, **bold**, [text](link), <br>
// ---------------------------------------------------------------------------

function runs(text: string, base: { bold?: boolean; size?: number; color?: string } = {}): TextRun[] {
  const out: TextRun[] = [];
  const cleaned = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\\\|/g, '|');
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|_[^_]+_)/g;
  let last = 0;
  for (const match of cleaned.matchAll(pattern)) {
    if (match.index! > last) out.push(new TextRun({ text: cleaned.slice(last, match.index), font: FONT, ...base }));
    const token = match[0];
    if (token.startsWith('`')) {
      out.push(
        new TextRun({
          text: token.slice(1, -1),
          font: MONO,
          size: (base.size ?? 20) - 2,
          color: base.color ?? 'A31515',
          bold: base.bold,
        }),
      );
    } else if (token.startsWith('**')) {
      out.push(new TextRun({ text: token.slice(2, -2), font: FONT, ...base, bold: true }));
    } else {
      out.push(new TextRun({ text: token.slice(1, -1), font: FONT, ...base, italics: true }));
    }
    last = match.index! + token.length;
  }
  if (last < cleaned.length) out.push(new TextRun({ text: cleaned.slice(last), font: FONT, ...base }));
  return out;
}

const paragraph = (
  text: string,
  opts: { bold?: boolean; size?: number; color?: string; after?: number; keepNext?: boolean } = {},
) => new Paragraph({ children: runs(text, opts), spacing: { after: opts.after ?? 120 }, keepNext: opts.keepNext });

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

const splitRow = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());

/** Column widths from content length, within sensible bounds, summing to the text width. */
function columnWidths(rows: string[][]): number[] {
  const columns = rows[0]!.length;
  const weights = Array.from({ length: columns }, (_, c) => {
    const longest = Math.max(...rows.map((r) => (r[c] ?? '').replace(/`|\*\*/g, '').length));
    return Math.min(Math.max(longest, 9), 60);
  });
  const total = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => Math.floor((w / total) * TEXT_WIDTH));
  widths[widths.length - 1]! += TEXT_WIDTH - widths.reduce((a, b) => a + b, 0);
  return widths;
}

const cellBorder = { style: BorderStyle.SINGLE, size: 4, color: COLORS.border };

/**
 * keepWithNext: the key/value table under an endpoint heading (Endpoint, Auth,
 * Headers) is kept on one page with the heading and the content that follows.
 */
function table(rows: string[][], headerRow: boolean, keepWithNext = !headerRow): Table {
  const widths = columnWidths(rows);
  return new Table({
    width: { size: TEXT_WIDTH, type: WidthType.DXA },
    columnWidths: widths,
    rows: rows.map(
      (row, r) =>
        new TableRow({
          tableHeader: headerRow && r === 0,
          cantSplit: true,
          children: row.map(
            (cell, c) =>
              new TableCell({
                width: { size: widths[c]!, type: WidthType.DXA },
                borders: { top: cellBorder, bottom: cellBorder, left: cellBorder, right: cellBorder },
                shading:
                  headerRow && r === 0
                    ? { type: ShadingType.CLEAR, color: 'auto', fill: COLORS.headerFill }
                    : !headerRow && c === 0
                      ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F7F9FC' }
                      : undefined,
                margins: { top: 40, bottom: 40, left: 80, right: 80 },
                children: cell.split(/<br\s*\/?>/i).map(
                  (part) =>
                    new Paragraph({
                      children: runs(part, { size: 18, bold: (headerRow && r === 0) || (!headerRow && c === 0) }),
                      spacing: { after: 0 },
                      keepNext: keepWithNext || (headerRow && r === 0),
                    }),
                ),
              }),
          ),
        }),
    ),
  });
}

// ---------------------------------------------------------------------------
// Code blocks: one paragraph per line, shaded, monospace
// ---------------------------------------------------------------------------

function codeBlock(code: string[]): Paragraph[] {
  const shown = code.length ? code : [''];
  return shown.map(
    (line, i) =>
      new Paragraph({
        children: [new TextRun({ text: line.length ? line.replace(/\t/g, '  ') : ' ', font: MONO, size: 16 })],
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: COLORS.codeFill },
        spacing: { after: i === shown.length - 1 ? 160 : 0, line: 240 },
        indent: { left: 113, right: 113 },
        keepLines: true,
      }),
  );
}

// ---------------------------------------------------------------------------
// Walk the Markdown
// ---------------------------------------------------------------------------

const body: (Paragraph | Table)[] = [];
let title = 'API reference';
let intro = '';
let i = 0;
let firstGroup = true;
let skipContents = false;
let lastWasHeading = false;

while (i < lines.length) {
  const line = lines[i]!;

  if (line.startsWith('# ')) {
    title = line.slice(2).trim();
    i++;
    continue;
  }
  if (!intro && line.startsWith('Generated ')) {
    intro = line;
    i++;
    continue;
  }
  // The Markdown contents list is replaced by Word's own table of contents
  if (line === '## Contents') {
    skipContents = true;
    i++;
    continue;
  }
  if (skipContents) {
    if (line.startsWith('## ')) skipContents = false;
    else {
      i++;
      continue;
    }
  }
  if (line.startsWith('<a id=') || line === '---' || line.trim() === '') {
    i++;
    continue;
  }
  if (line.startsWith('## ')) {
    const heading = line.slice(3).trim();
    const isGroup = heading !== 'Conventions';
    body.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        children: [new TextRun({ text: heading, font: FONT })],
        pageBreakBefore: isGroup || !firstGroup,
      }),
    );
    if (isGroup) firstGroup = false;
    i++;
    continue;
  }
  if (line.startsWith('### ')) {
    const text = line.slice(4).trim().replace(/`/g, '');
    const level = /^(GET|POST|PUT|PATCH|DELETE) /.test(text) ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3;
    const [method, ...rest] = text.split(' ');
    lastWasHeading = true;
    body.push(
      new Paragraph({
        heading: level,
        children:
          level === HeadingLevel.HEADING_2
            ? [
                new TextRun({ text: `${method}  `, font: MONO, bold: true, color: methodColor(method!) }),
                new TextRun({ text: rest.join(' '), font: MONO }),
              ]
            : [new TextRun({ text, font: FONT })],
      }),
    );
    i++;
    continue;
  }
  if (line.startsWith('```')) {
    const code: string[] = [];
    i++;
    while (i < lines.length && !lines[i]!.startsWith('```')) code.push(lines[i++]!);
    i++; // closing fence
    body.push(...codeBlock(code));
    continue;
  }
  if (line.startsWith('|')) {
    const rows: string[][] = [];
    while (i < lines.length && lines[i]!.startsWith('|')) {
      if (!/^\|\s*-{3}/.test(lines[i]!)) rows.push(splitRow(lines[i]!));
      i++;
    }
    // "| | |" header rows (key/value tables) are dropped: the first column is the label
    const keyValue = rows[0]!.every((c) => c === '');
    const data = keyValue ? rows.slice(1) : rows;
    if (data.length) {
      body.push(table(data, !keyValue));
      body.push(new Paragraph({ children: [], spacing: { after: 120 } }));
    }
    continue;
  }
  if (line.startsWith('- ')) {
    body.push(
      new Paragraph({
        children: runs(line.slice(2)),
        numbering: { reference: 'bullets', level: 0 },
        spacing: { after: 60 },
      }),
    );
    i++;
    continue;
  }
  if (/^\*\*[^*]+\*\*/.test(line)) {
    // label paragraphs such as "**Request body** (JSON)" / "**Response — HTTP 201**"
    body.push(
      new Paragraph({
        children: runs(line, { color: COLORS.accent }),
        spacing: { before: 120, after: 80 },
        keepNext: true,
      }),
    );
    i++;
    continue;
  }
  body.push(paragraph(line, { keepNext: body.at(-1) instanceof Paragraph && lastWasHeading }));
  lastWasHeading = false;
  i++;
}

function methodColor(method: string): string {
  return { GET: '2E7D32', POST: 'B26A00', PUT: '1565C0', PATCH: '6A1B9A', DELETE: 'C62828' }[method] ?? COLORS.accent;
}

// ---------------------------------------------------------------------------
// Document
// ---------------------------------------------------------------------------

const endpointCount = lines.filter((l) => /^### (GET|POST|PUT|PATCH|DELETE) /.test(l)).length;
const generated = intro.match(/Generated (\d{4}-\d{2}-\d{2})/)?.[1] ?? '';

// Other documents: "Name — subtitle" heading becomes the title page
const [docName = title, docSubtitle = ''] = title.split(' — ');
const displayName = isReference ? 'API Reference' : docName.charAt(0).toUpperCase() + docName.slice(1);

const titlePage = !isReference
  ? [
      new Paragraph({ children: [], spacing: { before: 3000 } }),
      new Paragraph({
        children: [new TextRun({ text: 'Chakrayudha Lottery', font: FONT, size: 28, color: COLORS.muted })],
        spacing: { after: 120 },
      }),
      new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: displayName, font: FONT })] }),
      new Paragraph({
        children: [new TextRun({ text: docSubtitle, font: FONT, size: 24 })],
        spacing: { after: 480 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: COLORS.accent, space: 8 } },
      }),
      paragraph(`Version of ${new Date().toISOString().slice(0, 10)}`, { color: COLORS.muted }),
      new Paragraph({ children: [new PageBreak()] }),
      new Paragraph({
        children: [new TextRun({ text: 'Contents', font: FONT, size: 32, bold: true, color: COLORS.accent })],
        spacing: { after: 200 },
      }),
      paragraph('If the contents are empty, right-click here and choose Update Field (Word asks on opening).', {
        size: 16,
        color: COLORS.muted,
      }),
      new TableOfContents('Contents', { hyperlink: true, headingStyleRange: '1-2' }),
    ]
  : [
      new Paragraph({ children: [], spacing: { before: 3000 } }),
      new Paragraph({
        children: [new TextRun({ text: 'Chakrayudha Lottery', font: FONT, size: 28, color: COLORS.muted })],
        spacing: { after: 120 },
      }),
      new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: 'API Reference', font: FONT })] }),
      new Paragraph({
        children: [
          new TextRun({
            text: 'Node.js backend — /api/v1 and the PHP-compatible routes of the current Android app',
            font: FONT,
            size: 24,
          }),
        ],
        spacing: { after: 480 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: COLORS.accent, space: 8 } },
      }),
      paragraph(
        `${endpointCount} endpoints · generated ${generated} from the code and real responses recorded by the test suite`,
        { color: COLORS.muted },
      ),
      paragraph(
        'Personal data in the examples is replaced by placeholders. Regenerate with `npm run docs:api` instead of editing this file; the Postman collection in `backend-node/postman/` contains the same requests.',
        { color: COLORS.muted },
      ),
      new Paragraph({ children: [new PageBreak()] }),
      // Not a heading, so "Contents" does not list itself
      new Paragraph({
        children: [new TextRun({ text: 'Contents', font: FONT, size: 32, bold: true, color: COLORS.accent })],
        spacing: { after: 200 },
      }),
      paragraph('If the contents are empty, right-click here and choose Update Field (Word asks on opening).', {
        size: 16,
        color: COLORS.muted,
      }),
      new TableOfContents('Contents', { hyperlink: true, headingStyleRange: '1-2' }),
    ];

const heading = (size: number, color = COLORS.accent) => ({
  run: { font: FONT, size, bold: true, color },
  paragraph: { spacing: { before: 240, after: 120 }, keepNext: true, keepLines: true },
});

const doc = new Document({
  creator: 'Chakrayudha backend (npm run docs:api)',
  title,
  description: isReference ? 'API reference for the Chakrayudha Lottery Node.js backend' : docSubtitle || title,
  features: { updateFields: true },
  styles: {
    default: { document: { run: { font: FONT, size: 20 } } },
    paragraphStyles: [
      {
        id: 'Title',
        name: 'Title',
        basedOn: 'Normal',
        next: 'Normal',
        run: { font: FONT, size: 56, bold: true, color: COLORS.accent },
        paragraph: { spacing: { before: 0, after: 120 } },
      },
      {
        id: 'Heading1',
        name: 'Heading 1',
        basedOn: 'Normal',
        next: 'Normal',
        quickFormat: true,
        ...heading(32),
        paragraph: { ...heading(32).paragraph, outlineLevel: 0, spacing: { before: 0, after: 200 } },
      },
      {
        id: 'Heading2',
        name: 'Heading 2',
        basedOn: 'Normal',
        next: 'Normal',
        quickFormat: true,
        ...heading(24, '000000'),
        paragraph: {
          ...heading(24).paragraph,
          outlineLevel: 1,
          spacing: { before: 360, after: 120 },
          border: { top: { style: BorderStyle.SINGLE, size: 6, color: COLORS.border, space: 8 } },
        },
      },
      {
        id: 'Heading3',
        name: 'Heading 3',
        basedOn: 'Normal',
        next: 'Normal',
        quickFormat: true,
        ...heading(22),
        paragraph: { ...heading(22).paragraph, outlineLevel: 2 },
      },
    ],
  },
  numbering: {
    config: [
      {
        reference: 'bullets',
        levels: [
          {
            level: 0,
            format: LevelFormat.BULLET,
            text: '•',
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 360, hanging: 240 } } },
          },
        ],
      },
    ],
  },
  sections: [
    {
      properties: {
        page: {
          size: { width: PAGE.width, height: PAGE.height },
          margin: { top: PAGE.margin, bottom: PAGE.margin, left: PAGE.margin, right: PAGE.margin },
        },
      },
      headers: {
        default: new Header({
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({
                  text: `Chakrayudha Lottery — ${displayName}`,
                  font: FONT,
                  size: 16,
                  color: COLORS.muted,
                }),
              ],
            }),
          ],
        }),
      },
      footers: {
        default: new Footer({
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({
                  children: ['Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES],
                  font: FONT,
                  size: 16,
                  color: COLORS.muted,
                }),
              ],
            }),
          ],
        }),
      },
      children: [...titlePage, ...body],
    },
  ],
});

// Drop the ZIP's folder entries: Word refuses such files when opened through a cloud
// co-editing service (OneDrive / SharePoint).
const packed = await JSZip.loadAsync(await Packer.toBuffer(doc));
const clean = new JSZip();
for (const [name, entry] of Object.entries(packed.files)) {
  if (!entry.dir) clean.file(name, await entry.async('nodebuffer'), { createFolders: false });
}
writeFileSync(target, await clean.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
console.log(`written ${path.relative(root, target)} (${endpointCount} endpoints)`);
