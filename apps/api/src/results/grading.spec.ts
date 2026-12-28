import { DEFAULT_MINIMUMS, gradeClass, gradeFor, levelOf, validMinimums } from './grading';

const jce = DEFAULT_MINIMUMS.JCE;
const msce = DEFAULT_MINIMUMS.MSCE;
const totals = (...marks: (number | null)[]) => ({
  totals: Object.fromEntries(marks.map((m, i) => [`s${i}`, m])),
});

describe('grading', () => {
  it('uses JCE for Forms 1-2 and MSCE for Forms 3-4', () => {
    expect([1, 2, 3, 4].map(levelOf)).toEqual(['JCE', 'JCE', 'MSCE', 'MSCE']);
  });

  it('grades on the boundaries', () => {
    expect([100, 80, 79, 40, 39, 0].map((m) => gradeFor('JCE', jce, m))).toEqual(['A', 'A', 'B', 'D', 'F', 'F']);
    expect([80, 79, 40, 39].map((m) => gradeFor('MSCE', msce, m))).toEqual(['1', '2', '8', '9']);
  });

  it('rejects scales with gaps or wrong order', () => {
    expect(validMinimums('JCE', jce)).toBe(true);
    expect(validMinimums('JCE', [80, 65, 50, 40, 10])).toBe(false);
    expect(validMinimums('JCE', [80, 80, 50, 40, 0])).toBe(false);
    expect(validMinimums('MSCE', jce)).toBe(false);
  });

  it('adds only the best six MSCE points', () => {
    // Points 1,1,2,3,4,5 count; the two 9s do not.
    const [s] = gradeClass('MSCE', msce, [totals(85, 90, 72, 66, 61, 56, 10, 20)]);
    expect(s.aggregate).toBe(16);
    expect(s.position).toBe(1);
  });

  it('gives no aggregate with fewer than six subjects', () => {
    const [s] = gradeClass('MSCE', msce, [totals(85, 85, 85, 85, 85)]);
    expect([s.aggregate, s.position]).toEqual([null, null]);
  });

  it('shares positions and skips incomplete students', () => {
    const rows = gradeClass('JCE', jce, [totals(70, 70), totals(90, 90), totals(60, 80), totals(100, null)]);
    expect(rows.map((r) => r.position)).toEqual([2, 1, 2, null]);
    expect(rows[0].ranked).toBe(3);
    expect(rows[3].grades).toEqual({ s0: 'A', s1: null });
  });
});