export const MIN_BILLABLE_STUDENTS = 100;
export const ANNUAL_DISCOUNT_PERCENT = 15;
export const TERMS_PER_YEAR = 3;
/** Days a school has to register its students and pay. Applied when invoicing is built. */
export const PAYMENT_GRACE_DAYS = 14;

/** Amounts in whole kwacha. */
export function quote(pricePerStudentTerm: number, activeStudents: number) {
  const billableStudents = Math.max(activeStudents, MIN_BILLABLE_STUDENTS);
  const perTerm = billableStudents * pricePerStudentTerm;
  const perYear = Math.round((perTerm * TERMS_PER_YEAR * (100 - ANNUAL_DISCOUNT_PERCENT)) / 100);
  return { billableStudents, perTerm, perYear };
}