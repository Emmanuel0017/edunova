import { BadRequestException, StreamableFile } from '@nestjs/common';
import { readSheet } from 'read-excel-file/node';
import writeXlsxFile from 'write-excel-file/node';

export type Format = 'xlsx' | 'csv';
export type Cell = string | number | null;

/** Handles quoted fields and both comma and semicolon files. */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const header = clean.split('\n', 1)[0];
  const separator = header.split(';').length > header.split(',').length ? ';' : ',';
  const rows: string[][] = [[]];
  let field = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (clean[i + 1] === '"') field += clean[++i];
      else quoted = false;
    } else if (c === '"' && !field) quoted = true;
    else if (c === separator || c === '\n') {
      rows.at(-1)!.push(field);
      field = '';
      if (c === '\n') rows.push([]);
    } else if (c !== '\r') field += c;
  }
  rows.at(-1)!.push(field);
  return rows;
}

export function toCsv(rows: Cell[][]) {
  const escape = (value: Cell) => {
    let text = value === null ? '' : String(value);
    // Stops a spreadsheet from running a name such as "=HYPERLINK(...)" as a formula.
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",;\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  // The leading mark makes Excel read the file as UTF-8.
  return `\uFEFF${rows.map((row) => row.map(escape).join(',')).join('\r\n')}\r\n`;
}

/** The first sheet of an Excel file, or a CSV file, as trimmed text. */
export async function readTable(buffer: Buffer, filename: string) {
  const name = filename.toLowerCase();
  if (!name.endsWith('.xlsx') && !name.endsWith('.csv')) {
    throw new BadRequestException('Upload an .xlsx or .csv file');
  }
  let rows: unknown[][];
  try {
    rows = name.endsWith('.csv') ? parseCsv(buffer.toString('utf8')) : await readSheet(buffer);
  } catch {
    throw new BadRequestException('That file could not be read');
  }
  return rows.map((row) => row.map((value) => String(value ?? '').trim()));
}

function excelCell(value: Cell, heading: boolean) {
  const fontWeight = heading ? ('bold' as const) : undefined;
  if (value === null) return null;
  return typeof value === 'number'
    ? { value, type: Number, fontWeight }
    : { value, type: String, fontWeight };
}

export async function download(name: string, header: string[], rows: Cell[][], format: Format = 'xlsx') {
  const all = [header, ...rows];
  const file = `${name.replace(/[^a-zA-Z0-9 _-]/g, '-')}.${format}`;
  const buffer =
    format === 'csv'
      ? Buffer.from(toCsv(all))
      : await writeXlsxFile(all.map((row, i) => row.map((value) => excelCell(value, i === 0)))).toBuffer();
  return new StreamableFile(buffer, {
    type:
      format === 'csv'
        ? 'text/csv; charset=utf-8'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    disposition: `attachment; filename="${file}"`,
  });
}