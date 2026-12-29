import { studentRows } from './student-rows';
import { parseCsv, toCsv } from './table';

describe('CSV', () => {
  it('reads quoted and semicolon files', () => {
    expect(parseCsv('\uFEFFName,Sex\r\n"Banda, ""Jr""",F')).toEqual([['Name', 'Sex'], ['Banda, "Jr"', 'F']]);
    expect(parseCsv('Name;Sex\nJohn Phiri;M')).toEqual([['Name', 'Sex'], ['John Phiri', 'M']]);
  });

  it('does not let a name run as a formula', () => {
    expect(toCsv([['=1+1', -5]])).toBe("\uFEFF'=1+1,-5\r\n");
  });
});

describe('student rows', () => {
  it('finds the headings, splits full names and reports bad rows', () => {
    const table = [['FORM 1C'], ['No', 'NAME', 'SEX'], ['1', 'KENAN  KHAMISI', '10'], ['', '', ''], ['2', 'Mary Jane Phiri', 'female']];
    const rows = studentRows(table, 'LAST_FIRST');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ line: 3, firstName: 'KHAMISI', lastName: 'KENAN', sex: null });
    expect(rows[0].errors).toEqual(['Sex must be M or F, not "10"']);
    expect(rows[1]).toMatchObject({ line: 5, firstName: 'Jane Phiri', lastName: 'Mary', sex: 'F', errors: [] });
  });

  it('refuses a file without the needed columns', () => {
    expect(() => studentRows([['Name', 'Class']])).toThrow('Sex column');
  });
});