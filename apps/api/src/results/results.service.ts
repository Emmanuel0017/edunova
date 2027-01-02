import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import type { AccessPayload } from '../auth/auth.types';
import { MarksService } from '../marks/marks.service';
import { lockSheet, sheetStatus } from '../marks/sheet-lock';
import type { SheetStatus } from '../generated/prisma/client';
import type { Tx } from '../prisma/prisma.service';
import { TenantService } from '../prisma/tenant.service';
import type { ClassTermDto, ReturnSheetDto, SheetDto, WithdrawDto } from './results.dto';
import { GradingService } from './grading.service';
import { gradeClass, levelOf } from './grading';
import { assertOwnTermClass } from '../academics/class-access';

// Passed to MarksService.sheet: who may act on a sheet they do not teach.
const SUBMIT_ANY = ['assessments:manage'];
const REVIEW = ['results:approve', 'results:publish'];

type Sheet = Awaited<ReturnType<MarksService['sheet']>>;

/** Every student needs a score or an absence in every assessment. */
function assertComplete({ assessments, students, caWeight }: Sheet, label: string) {
  if (caWeight > 0 && !assessments.some((a) => a.type === 'CA')) {
    throw new ConflictException(`${label}: no CA has been set`);
  }
  if (caWeight < 100 && !assessments.some((a) => a.type === 'EXAM')) {
    throw new ConflictException(`${label}: no exam has been set`);
  }
  const blank = students.filter((s) => s.marks.some((m) => m.score === null && !m.absent));
  if (blank.length) {
    throw new ConflictException({
      message: `${label}: ${blank.length} student(s) have missing marks`,
      studentIds: blank.map((s) => s.id),
    });
  }
}

@Injectable()
export class ResultsService {
  constructor(
    private readonly tenant: TenantService,
    private readonly cls: ClsService,
    private readonly marks: MarksService,
    private readonly grading: GradingService,
  ) {}

  submit(dto: SheetDto, user: AccessPayload) {
    return this.tenant.run(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext(${dto.termId}))`;
      await lockSheet(tx, dto);
      const sheet = await this.marks.sheet(tx, dto, user, SUBMIT_ANY);
      if (sheet.status !== 'DRAFT') throw new ConflictException('Already submitted');
      assertComplete(sheet, 'Cannot submit');
      await this.move(tx, dto, 'SUBMITTED', 'SUBMIT', user);
    });
  }

  approve(dto: SheetDto, user: AccessPayload) {
    return this.tenant.run(async (tx) => {
      await lockSheet(tx, dto);
      if ((await sheetStatus(tx, dto)) !== 'SUBMITTED') {
        throw new ConflictException('Only submitted results can be approved');
      }
      await this.move(tx, dto, 'APPROVED', 'APPROVE', user);
    });
  }

  /** Sends a sheet back to the teachers for correction. */
  sendBack({ note, ...key }: ReturnSheetDto, user: AccessPayload) {
    return this.tenant.run(async (tx) => {
      await lockSheet(tx, key);
      if ((await sheetStatus(tx, key)) === 'DRAFT') throw new ConflictException('Not submitted yet');
      if (await tx.publication.count({ where: { termId: key.termId, classId: key.classId } })) {
        throw new ConflictException('Withdraw the published results first');
      }
      await this.move(tx, key, 'DRAFT', 'RETURN', user, note);
    });
  }

  progress(dto: ClassTermDto, user: AccessPayload) {
    return this.tenant.run(async (tx) => {
      await assertOwnTermClass(tx, user, dto);
      const subjects = await this.subjects(tx, dto);
      const rows = [];
      for (const subject of subjects) {
        rows.push({ ...subject, status: await sheetStatus(tx, { ...dto, subjectId: subject.id }) });
      }
      const published = await tx.publication.findFirst({ where: dto, select: { publishedAt: true } });
      return { publishedAt: published?.publishedAt ?? null, subjects: rows };
    });
  }

  /** Freezes a copy of the class results. Every subject must be approved. */
  publish(dto: ClassTermDto, user: AccessPayload) {
    const schoolId = this.cls.get<string>('schoolId');
    return this.tenant.run(async (tx) => {
      const subjects = await this.subjects(tx, dto);
      const students = new Map<string, any>();
      const included = [];

      for (const subject of subjects) {
        const key = { ...dto, subjectId: subject.id };
        await lockSheet(tx, key);
        const sheet = await this.marks.sheet(tx, key, user, REVIEW);
        if (!sheet.students.length) continue; // nobody in this class takes it
        if (sheet.status !== 'APPROVED') throw new ConflictException(`${subject.name} is not approved`);
        assertComplete(sheet, subject.name);

        included.push({ ...subject, caWeight: sheet.caWeight });
        for (const { marks, total, ...student } of sheet.students) {
          const row = students.get(student.id) ?? { ...student, totals: {} };
          row.totals[subject.id] = total; // null when absent from part of it
          students.set(student.id, row);
        }
      }
      if (!included.length) throw new ConflictException('There are no results to publish');

      const rows = [...students.values()].sort(
        (a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName),
      );
      const { form } = await tx.schoolClass.findUniqueOrThrow({ where: { id: dto.classId } });
      const level = levelOf(form);
      const minimums = await this.grading.minimums(tx, level);
      // The scale is stored too, so a later change does not alter what was released.
      const results = { level, minimums, subjects: included, students: gradeClass(level, minimums, rows) };
      await tx.publication.create({ data: { ...dto, schoolId, publishedById: user.sub, results } });
      await this.log(tx, dto, 'PUBLISH', user);
      return { subjects: included.length, students: rows.length };
    });
  }

  withdraw({ note, ...dto }: WithdrawDto, user: AccessPayload) {
    return this.tenant.run(async (tx) => {
      const { count } = await tx.publication.deleteMany({ where: dto });
      if (!count) throw new NotFoundException('These results are not published');
      await this.log(tx, dto, 'WITHDRAW', user, note);
    });
  }

  async published({ termId, classId }: ClassTermDto, user: AccessPayload) {
    const row = await this.tenant.run(async (tx) => {
      await assertOwnTermClass(tx, user, { termId, classId });
      return tx.publication.findFirst({ where: { termId, classId } });
    });
    if (!row) throw new NotFoundException('These results are not published');
    return { publishedAt: row.publishedAt, ...(row.results as object) };
  }

    /** One student's report, taken from the published copy. */
  async studentReport(studentId: string, dto: ClassTermDto, user: AccessPayload) {
    const { publishedAt, students, ...rest } = (await this.published(dto, user)) as any;
    const student = students.find((s: any) => s.id === studentId);
    if (!student) throw new NotFoundException('No published results for this student');
    return { publishedAt, ...rest, student };
  }

  history({ termId, classId, subjectId }: SheetDto) {
    return this.tenant.run(async (tx) => {
      const events = await tx.resultEvent.findMany({
        where: { termId, classId, OR: [{ subjectId }, { subjectId: null }] },
        orderBy: { createdAt: 'asc' },
      });
      const assessments = await tx.assessment.findMany({ where: { termId, classId, subjectId } });
      const changes = await tx.markHistory.findMany({
        where: { assessmentId: { in: assessments.map((a) => a.id) } },
        orderBy: { id: 'asc' },
      });
      return {
        events,
        // BigInt ids cannot be sent as JSON, and the order already says what came first.
        markChanges: changes.map(({ id, schoolId, ...change }) => change),
      };
    });
  }

  /** Subjects taught in the class that year, plus any that have assessments this term. */
  private async subjects(tx: Tx, { termId, classId }: ClassTermDto) {
    const term = await tx.term.findUnique({ where: { id: termId } });
    if (!term || !(await tx.schoolClass.findUnique({ where: { id: classId } }))) {
      throw new NotFoundException('Unknown term or class');
    }
    return tx.subject.findMany({
      where: {
        OR: [
          { teaching: { some: { classId, academicYearId: term.academicYearId } } },
          { assessments: { some: { classId, termId } } },
        ],
      },
      select: { id: true, code: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  private async move(tx: Tx, key: SheetDto, status: SheetStatus, action: string, user: AccessPayload, note?: string) {
    const schoolId = this.cls.get<string>('schoolId');
    const { termId, classId, subjectId } = key;
    await tx.resultSheet.upsert({
      where: { schoolId_termId_classId_subjectId: { schoolId, termId, classId, subjectId } },
      update: { status },
      create: { schoolId, termId, classId, subjectId, status },
    });
    await this.log(tx, key, action, user, note);
  }

  private log(tx: Tx, key: ClassTermDto & { subjectId?: string }, action: string, user: AccessPayload, note?: string) {
    const schoolId = this.cls.get<string>('schoolId');
    const { termId, classId, subjectId } = key;
    return tx.resultEvent.create({
      data: { schoolId, termId, classId, subjectId, action, note, userId: user.sub },
    });
  }
}