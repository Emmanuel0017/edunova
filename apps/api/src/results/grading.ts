export type Level = 'JCE' | 'MSCE';

export const GRADES: Record<Level, string[]> = {
  JCE: ['A', 'B', 'C', 'D', 'F'],
  MSCE: ['1', '2', '3', '4', '5', '6', '7', '8', '9'],
};

// PROVISIONAL: schools differ and MANEB's cut-offs are not confirmed.
export const DEFAULT_MINIMUMS: Record<Level, number[]> = {
  JCE: [80, 65, 50, 40, 0],
  MSCE: [80, 70, 65, 60, 55, 50, 45, 40, 0],
};

export const levelOf = (form: number): Level => (form <= 2 ? 'JCE' : 'MSCE');

/** One minimum per grade, strictly falling, ending at 0 so every mark has a grade. */
export function validMinimums(level: Level, minimums: number[]) {
  return (
    minimums.length === GRADES[level].length &&
    minimums.every((m, i) => m <= 100 && (i === 0 || m < minimums[i - 1])) &&
    minimums.at(-1) === 0
  );
}

export const gradeFor = (level: Level, minimums: number[], total: number) =>
  GRADES[level][minimums.findIndex((min) => total >= min)];

/**
 * Adds grades, average, aggregate and position to each student.
 * JCE ranks by average mark. MSCE ranks by aggregate: the best six points, lower is better.
 * Equal students share a position. Anyone missing a total is not ranked.
 */
export function gradeClass<T extends { totals: Record<string, number | null> }>(
  level: Level,
  minimums: number[],
  students: T[],
) {
  const graded = students.map((student) => {
    const entries = Object.entries(student.totals);
    const totals = entries.map(([, t]) => t).filter((t): t is number => t !== null);
    const grades = Object.fromEntries(
      entries.map(([id, t]) => [id, t === null ? null : gradeFor(level, minimums, t)]),
    );
    const complete = totals.length === entries.length;
    const average = totals.length
      ? Math.round((totals.reduce((a, b) => a + b, 0) / totals.length) * 10) / 10
      : null;

    let aggregate: number | null = null;
    if (level === 'MSCE' && totals.length >= 6) {
      const points = totals.map((t) => Number(gradeFor(level, minimums, t))).sort((a, b) => a - b);
      aggregate = points.slice(0, 6).reduce((a, b) => a + b, 0);
    }

    // Higher is always better here, so aggregates are negated.
    const score = !complete ? null : level === 'JCE' ? average : aggregate === null ? null : -aggregate;
    return { ...student, grades, average, aggregate, score };
  });

  const ranked = graded.filter((s) => s.score !== null).length;
  return graded.map(({ score, ...student }) => ({
    ...student,
    position: score === null ? null : 1 + graded.filter((o) => o.score !== null && o.score > score).length,
    ranked,
  }));
}