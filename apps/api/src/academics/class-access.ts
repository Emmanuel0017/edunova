import { ForbiddenException } from '@nestjs/common';
import type { AccessPayload } from '../auth/auth.types';
import type { Tx } from '../prisma/prisma.service';

// These roles see every class. A teacher sees only their own.
const LEADERSHIP = ['SCHOOL_ADMIN', 'HEAD_TEACHER', 'EXAM_OFFICER'];

export const seesAllClasses = (user: AccessPayload) => user.roles.some((r) => LEADERSHIP.includes(r));

/** 'any' is a class they teach or look after; 'form' only one they are form teacher of. */
export type Link = 'any' | 'form';

interface ClassYear {
  academicYearId: string;
  classId: string;
}

export async function ownClasses(tx: Tx, user: AccessPayload, link: Link = 'any'): Promise<ClassYear[]> {
  const query = {
    where: { teacher: { userId: user.sub } },
    select: { academicYearId: true, classId: true },
  };
  const form = await tx.formTeacher.findMany(query);
  return link === 'form' ? form : [...form, ...(await tx.teachingAssignment.findMany(query))];
}

export async function assertOwnClass(tx: Tx, user: AccessPayload, wanted: ClassYear, link: Link = 'any') {
  if (seesAllClasses(user)) return;
  const own = await ownClasses(tx, user, link);
  if (!own.some((c) => c.classId === wanted.classId && c.academicYearId === wanted.academicYearId)) {
    throw new ForbiddenException(
      link === 'form' ? 'You are not the form teacher of this class' : 'This is not one of your classes',
    );
  }
}

export async function assertOwnTermClass(
  tx: Tx,
  user: AccessPayload,
  { termId, classId }: { termId: string; classId: string },
  link: Link = 'any',
) {
  if (seesAllClasses(user)) return;
  const term = await tx.term.findUnique({ where: { id: termId } });
  await assertOwnClass(tx, user, { classId, academicYearId: term?.academicYearId ?? '' }, link);
}

export async function assertFormTeacherOfStudent(tx: Tx, user: AccessPayload, studentId: string) {
  if (seesAllClasses(user)) return;
  const own = await ownClasses(tx, user, 'form');
  const found = await tx.enrolment.count({ where: { studentId, OR: own } });
  if (!found) throw new ForbiddenException('You are not the form teacher of this student');
}