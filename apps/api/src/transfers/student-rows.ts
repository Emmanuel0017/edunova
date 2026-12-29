import { BadRequestException } from '@nestjs/common';

export type NameOrder = 'FIRST_LAST' | 'LAST_FIRST';

export interface StudentRow {
  line: number;
  admissionNumber?: string;
  firstName: string;
  lastName: string;
  sex: 'M' | 'F' | null;
  errors: string[];
}

// Column titles seen in school spreadsheets, compared without spaces or punctuation.
const COLUMNS = {
  admissionNumber: ['admissionnumber', 'admissionno', 'admno', 'admission', 'regno', 'registrationnumber'],
  firstName: ['firstname', 'firstnames', 'forename', 'othernames'],
  lastName: ['lastname', 'surname'],
  name: ['name', 'fullname', 'studentname', 'nameofstudent'],
  sex: ['sex', 'gender'],
};
const SEXES: Record<string, 'M' | 'F'> = { m: 'M', male: 'M', boy: 'M', f: 'F', female: 'F', girl: 'F' };

/** Turns a table into students, noting what is wrong with each row. */
export function studentRows(table: string[][], nameOrder: NameOrder = 'FIRST_LAST'): StudentRow[] {
  const key = (value: string) => value.toLowerCase().replace(/[^a-z]/g, '');
  // Schools often put a title above the headings, so look for the heading row.
  const start = table.findIndex((row) => row.some((c) => COLUMNS.sex.includes(key(c))));
  const titles = start < 0 ? [] : table[start].map(key);
  const column = (field: keyof typeof COLUMNS) => titles.findIndex((t) => COLUMNS[field].includes(t));
  const [adm, first, last, full, sex] = (['admissionNumber', 'firstName', 'lastName', 'name', 'sex'] as const).map(column);
  if (start < 0 || (full < 0 && (first < 0 || last < 0))) {
    throw new BadRequestException('The file needs a Sex column and either Name, or First name and Surname');
  }

  const rows: StudentRow[] = [];
  table.slice(start + 1).forEach((cells, i) => {
    const at = (index: number) => (index < 0 ? '' : (cells[index] ?? '').replace(/\s+/g, ' ').trim());
    if (![adm, first, last, full, sex].some((index) => at(index))) return; // blank line

    let firstName = at(first);
    let lastName = at(last);
    if (first < 0 || last < 0) {
      const words = at(full).split(' ').filter(Boolean);
      const surname = nameOrder === 'LAST_FIRST' ? words.shift() : words.pop();
      firstName = words.join(' ');
      lastName = surname ?? '';
    }
    const row: StudentRow = {
      line: start + i + 2, // the row number as the spreadsheet shows it
      admissionNumber: at(adm).toUpperCase() || undefined,
      firstName,
      lastName,
      sex: SEXES[at(sex).toLowerCase()] ?? null,
      errors: [],
    };
    if (!firstName || !lastName) row.errors.push('A first name and a surname are needed');
    if (firstName.length > 60 || lastName.length > 60) row.errors.push('Name is too long');
    if ((row.admissionNumber?.length ?? 0) > 30) row.errors.push('Admission number is too long');
    if (!row.sex) row.errors.push(`Sex must be M or F, not "${at(sex)}"`);
    rows.push(row);
  });
  return rows;
}