import type { Tx } from '../prisma/prisma.service';

/**
 * One number per row: the school's own where given, otherwise the next free YEAR/0001.
 * If two people add students at the same moment, the unique index rejects the second.
 */
export async function admissionNumbers(tx: Tx, academicYearId: string, rows: { admissionNumber?: string }[]) {
  const given = rows.map((r) => r.admissionNumber?.trim().toUpperCase() || null);
  if (given.every((n) => n !== null)) return given as string[];

  const year = await tx.academicYear.findUniqueOrThrow({ where: { id: academicYearId } });
  const prefix = `${year.startDate.getUTCFullYear()}/`;
  const existing = await tx.student.findMany({
    where: { admissionNumber: { startsWith: prefix } },
    select: { admissionNumber: true },
  });
  const taken = [...existing.map((s) => s.admissionNumber), ...given.filter((n) => n?.startsWith(prefix))];
  let last = Math.max(0, ...taken.map((n) => Number(n!.slice(prefix.length)) || 0));
  return given.map((n) => n ?? `${prefix}${String(++last).padStart(4, '0')}`);
}