import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException,
} from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import type { AccessPayload } from '../auth/auth.types';
import type { RoleCode } from '../generated/prisma/client';
import type { Tx } from '../prisma/prisma.service';
import { TenantService } from '../prisma/tenant.service';
import type { CreateAssessmentDto, SaveMarksDto, SheetQueryDto } from './marks.dto';
import { assertDraft, sheetStatus } from './sheet-lock';
import { termTotal } from './total';

const MANAGE = ['assessments:manage'];
const VIEW_ALL = ['assessments:manage', 'results:approve', 'school:manage'];

@Injectable()
export class MarksService {
  constructor(
    private readonly tenant: TenantService,
    private readonly cls: ClsService,
  ) {}

  async setCaWeight(termId: string, caWeight: number) {
    await this.tenant.run(async (tx) => {
      // Blocks submissions while the weight changes (they take the shared form of this lock).
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${termId}))`;
      if (await tx.resultSheet.count({ where: { termId, status: { not: 'DRAFT' } } })) {
        throw new ConflictException('Results for this term are already submitted');
      }
      const { count } = await tx.term.updateMany({ where: { id: termId }, data: { caWeight } });
      if (!count) throw new NotFoundException();
    });
  }

  marksheet(query: SheetQueryDto, user: AccessPayload) {
    // The form teacher may read every subject's sheet for their class, but not change it.
    return this.tenant.run((tx) => this.sheet(tx, query, user, VIEW_ALL, true));
  }

  /** The sheet with its totals. `anyClass` lists permissions that skip the teaching check. */
  async sheet(tx: Tx, query: SheetQueryDto, user: AccessPayload, anyClass: string[], formTeacherToo = false) {
    const { termId, classId, subjectId } = query;
    const { term, form } = await this.context(tx, query, user, anyClass, formTeacherToo);
    const assessments = await tx.assessment.findMany({
      where: { termId, classId, subjectId },
      include: { marks: true },
      orderBy: [{ type: 'asc' }, { number: 'asc' }],
    });
    const students = await this.roster(tx, term.academicYearId, classId, subjectId, form);

    return {
      status: await sheetStatus(tx, query),
      caWeight: term.caWeight,
      assessments: assessments.map(({ id, type, number, maxScore }) => ({ id, type, number, maxScore })),
      students: students.map((student) => {
        const cells = assessments.map((a) => {
          const mark = a.marks.find((m) => m.studentId === student.id);
          return {
            assessmentId: a.id,
            type: a.type,
            maxScore: a.maxScore,
            score: mark?.score == null ? null : Number(mark.score),
            absent: mark?.absent ?? false,
            version: mark?.version ?? 0,
          };
        });
        return {
          ...student,
          marks: cells.map(({ type, maxScore, ...cell }) => cell),
          total: termTotal(cells, term.caWeight),
        };
      }),
    };
  }

  createAssessment(dto: CreateAssessmentDto, user: AccessPayload) {
    if (dto.type === 'EXAM' && dto.number !== 1) throw new BadRequestException('There is only one exam');
    const schoolId = this.cls.get<string>('schoolId');
    return this.tenant.run(async (tx) => {
      await this.context(tx, dto, user, MANAGE);
      await assertDraft(tx, dto);
      return tx.assessment.create({ data: { ...dto, schoolId } });
    });
  }

  deleteAssessment(id: string, user: AccessPayload) {
    return this.tenant.run(async (tx) => {
      const assessment = await this.findAssessment(tx, id);
      await this.context(tx, assessment, user, MANAGE);
      await assertDraft(tx, assessment);
      if (await tx.mark.count({ where: { assessmentId: id } })) {
        throw new ConflictException('Clear its marks before deleting it');
      }
      await tx.assessment.delete({ where: { id } });
    });
  }

  /** All or nothing: if any cell changed since it was read, no cell is saved. */
  saveMarks(assessmentId: string, { marks }: SaveMarksDto, user: AccessPayload) {
    const schoolId = this.cls.get<string>('schoolId');
    return this.tenant.run(async (tx) => {
      const assessment = await this.findAssessment(tx, assessmentId);
      const { term, form } = await this.context(tx, assessment, user, MANAGE);
      await assertDraft(tx, assessment);
      // Read by the history trigger.
      await tx.$executeRaw`SELECT set_config('app.user_id', ${user.sub}, true)`;
      const { classId, subjectId, maxScore } = assessment;
      const students = await this.roster(tx, term.academicYearId, classId, subjectId, form);
      const allowed = new Set(students.map((s) => s.id));
      const stale: string[] = [];

      for (const { studentId, score, absent, version } of marks) {
        if (!allowed.has(studentId)) throw new BadRequestException('A student does not take this subject here');
        if (absent && score !== null) throw new BadRequestException('An absent student cannot have a score');
        if (score !== null && score > maxScore) throw new BadRequestException(`Scores are out of ${maxScore}`);

        const where = { assessmentId, studentId, version };
        const data = { score, absent, updatedById: user.sub };
        const empty = score === null && !absent;
        let saved: number;
        if (version === 0) {
          if (empty) continue;
          const result = await tx.mark.createMany({
            data: [{ ...data, schoolId, assessmentId, studentId }],
            skipDuplicates: true,
          });
          saved = result.count;
        } else if (empty) {
          saved = (await tx.mark.deleteMany({ where })).count;
        } else {
          const result = await tx.mark.updateMany({ where, data: { ...data, version: { increment: 1 } } });
          saved = result.count;
        }
        if (!saved) stale.push(studentId);
      }

      // Throwing rolls back the whole transaction.
      if (stale.length) {
        throw new ConflictException({ message: 'Someone else changed these marks. Reload.', studentIds: stale });
      }
      return { saved: marks.length };
    });
  }

  private async findAssessment(tx: Tx, id: string) {
    const assessment = await tx.assessment.findUnique({ where: { id } });
    if (!assessment) throw new NotFoundException();
    return assessment;
  }

  /** Loads the term and class, and checks this user may work on this subject there. */
  private async context(
    tx: Tx,
    { termId, classId, subjectId }: SheetQueryDto,
    user: AccessPayload,
    anyClass: string[],
    formTeacherToo = false,
  ) {
    const term = await tx.term.findUnique({ where: { id: termId } });
    const schoolClass = await tx.schoolClass.findUnique({ where: { id: classId } });
    if (!term || !schoolClass || !(await tx.subject.findUnique({ where: { id: subjectId } }))) {
      throw new NotFoundException('Unknown term, class or subject');
    }

    const overseer = await tx.role.count({
      where: { code: { in: user.roles as RoleCode[] }, permissions: { hasSome: anyClass } },
    });
    if (!overseer) {
      const assigned = await tx.teachingAssignment.count({
        where: { classId, subjectId, academicYearId: term.academicYearId, teacher: { userId: user.sub } },
      });
      const looksAfter =
        formTeacherToo &&
        (await tx.formTeacher.count({
          where: { classId, academicYearId: term.academicYearId, teacher: { userId: user.sub } },
        }));
      if (!assigned && !looksAfter) throw new ForbiddenException('You do not teach this subject in this class');
    }
    return { term, form: schoolClass.form };
  }

  private async roster(tx: Tx, academicYearId: string, classId: string, subjectId: string, form: number) {
    const settings = await tx.schoolSettings.findFirst();
    const byChoice = form >= (settings?.subjectChoiceFromForm ?? 3);
    return tx.student.findMany({
      where: {
        status: 'ACTIVE',
        enrolments: { some: { academicYearId, classId } },
        registrations: byChoice ? { some: { academicYearId, subjectId } } : undefined,
      },
      select: { id: true, admissionNumber: true, firstName: true, lastName: true, sex: true },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });
  }
}