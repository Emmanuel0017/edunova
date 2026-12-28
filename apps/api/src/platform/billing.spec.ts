import { quote } from './billing';

describe('billing', () => {
  it('charges at least 100 students', () => {
    expect(quote(700, 12)).toEqual({ billableStudents: 100, perTerm: 70_000, perYear: 178_500 });
  });

  it('takes 15% off three terms paid yearly', () => {
    expect(quote(700, 450)).toEqual({ billableStudents: 450, perTerm: 315_000, perYear: 803_250 });
  });
});