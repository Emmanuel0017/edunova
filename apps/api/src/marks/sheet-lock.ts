import { ConflictException } from '@nestjs/common';
import type { Tx } from '../prisma/prisma.service';

export interface SheetKey {
  termId: string;
  classId: string;
  subjectId: string;
}

/** Held until the transaction ends, so saving and submitting one sheet cannot overlap. */
export async function lockSheet(tx: Tx, { termId, classId, subjectId }: SheetKey) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${termId}:${classId}:${subjectId}`}))`;
}

export async function sheetStatus(tx: Tx, { termId, classId, subjectId }: SheetKey) {
  const sheet = await tx.resultSheet.findFirst({ where: { termId, classId, subjectId } });
  return sheet?.status ?? 'DRAFT';
}

export async function assertDraft(tx: Tx, key: SheetKey) {
  await lockSheet(tx, key);
  const status = await sheetStatus(tx, key);
  if (status !== 'DRAFT') throw new ConflictException(`These results are ${status.toLowerCase()} and locked`);
}