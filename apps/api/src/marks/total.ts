export interface Component {
  type: 'CA' | 'EXAM';
  maxScore: number;
  score: number | null; // null: not entered, or absent
}

/**
 * Term total out of 100. All CAs together are worth `caWeight`, however many there are.
 * With two CAs out of 20 and caWeight 40 this is CA1 + CA2 + exam × 0.6.
 * Returns null while anything is missing, so no one is ranked on partial marks.
 */
export function termTotal(components: Component[], caWeight: number): number | null {
  const cas = components.filter((c) => c.type === 'CA');
  const exam = components.find((c) => c.type === 'EXAM');
  if ((caWeight > 0 && cas.length === 0) || (caWeight < 100 && !exam)) return null;
  if (components.some((c) => c.score === null)) return null;

  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const ca = cas.length ? sum(cas.map((c) => c.score!)) / sum(cas.map((c) => c.maxScore)) : 0;
  const end = exam ? exam.score! / exam.maxScore : 0;
  // The small offset stops an exact .5 rounding down through floating point error.
  return Math.round(ca * caWeight + end * (100 - caWeight) + 1e-9);
}