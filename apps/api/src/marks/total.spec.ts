import { termTotal, Component } from './total';

const ca = (score: number | null, maxScore = 20): Component => ({ type: 'CA', score, maxScore });
const exam = (score: number | null): Component => ({ type: 'EXAM', score, maxScore: 100 });

describe('termTotal', () => {
  // CA1, CA2, end of term, AGGR-SCORE: copied from the school's results sheet.
  it.each([
    [13, 15, 65, 67],
    [15, 12, 51, 58],
    [9, 8, 40, 41],
    [13, 15, 58, 63],
    [13, 12, 19, 36],
    [12, 12, 13, 32],
    [0, 0, 0, 0],
  ])('CA %i + %i, exam %i gives %i', (a, b, end, expected) => {
    expect(termTotal([ca(a), ca(b), exam(end)], 40)).toBe(expected);
  });

  it('keeps CA worth the same with one or three CAs', () => {
    expect(termTotal([ca(15), exam(50)], 40)).toBe(60);
    expect(termTotal([ca(15), ca(15), ca(15), exam(50)], 40)).toBe(60);
  });

  it('gives no total while something is missing', () => {
    expect(termTotal([ca(15), ca(null), exam(50)], 40)).toBeNull();
    expect(termTotal([ca(15)], 40)).toBeNull();
    expect(termTotal([exam(50)], 40)).toBeNull();
  });
});