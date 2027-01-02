import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { assertOwnClass, assertOwnTermClass, seesAllClasses } from '../academics/class-access';
import type { AccessPayload } from '../auth/auth.types';
import type { Tx } from '../prisma/prisma.service';
import { TenantService } from '../prisma/tenant.service';
import { ResultsService } from '../results/results.service';
import { admissionNumbers } from '../students/admission-numbers';
import { studentRows } from './student-rows';
import { Cell, download, readTable } from './table';
import type { ExportResultsDto, ExportStudentsDto, ImportStudentsFileDto } from './transfers.dto';

export interface Upload {
  buffer: Buffer;
  originalname: string;
}

const MAX_ROWS = 500;

@Injectable()
export class TransfersService {
  constructor(
    private readonly tenant: TenantService,
    private readonly cls: ClsService,
    private readonly results: ResultsService,
  ) {}

  async exportStudents({ academicYearId, classId, format }: ExportStudentsDto, user: AccessPayload) {
    if (classId && !academicYearId) throw new BadRequestException('academicYearId is required with classId');
    const rows = await this.tenant.run(async (tx) => {
      if (!seesAllClasses(user)) {
        if (!academicYearId || !classId) throw new ForbiddenException('Choose your own form class');
        await assertOwnClass(tx, user, { academicYearId, classId }, 'form');
      }
      const students = await tx.student.findMany({
        where: academicYearId ? { enrolments: { some: { academicYearId, classId } } } : {},
        include: {
          enrolments: {
            where: { academicYearId },
            include: { schoolClass: true },
            orderBy: { academicYear: { startDate: 'desc' } },
            take: 1,
          },
        },
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      });
      await this.log(tx, user, 'EXPORT_STUDENTS', students.length, { academicYearId, classId, format });
      return students.map((s) => [
        s.admissionNumber, s.firstName, s.lastName, s.sex,
        s.enrolments[0]?.schoolClass.name ?? null, s.status,
      ]);
    });
    const header = ['Admission number', 'First name', 'Surname', 'Sex', 'Class', 'Status'];
    return download('students', header, rows, format);
  }

  /** The published copy only, so a file never disagrees with what parents see. */
  async exportResults({ termId, classId, format }: ExportResultsDto, user: AccessPayload) {
    await this.tenant.run((tx) => assertOwnTermClass(tx, user, { termId, classId }, 'form'));
    const published = (await this.results.published({ termId, classId }, user)) as any;
    const { level, subjects, students } = published;
    const header = [
      'Position', 'Admission number', 'First name', 'Surname', 'Sex',
      ...subjects.flatMap((s: any) => [s.name, `${s.name} grade`]),
      'Average', ...(level === 'MSCE' ? ['Aggregate'] : []),
    ];
    const rows: Cell[][] = [...students]
      .sort((a: any, b: any) => (a.position ?? Infinity) - (b.position ?? Infinity))
      .map((s: any) => [
        s.position, s.admissionNumber, s.firstName, s.lastName, s.sex,
        ...subjects.flatMap((subject: any) => [s.totals[subject.id] ?? null, s.grades[subject.id] ?? null]),
        s.average, ...(level === 'MSCE' ? [s.aggregate] : []),
      ]);
    const name = await this.tenant.run(async (tx) => {
      const found = await tx.schoolClass.findUniqueOrThrow({ where: { id: classId } });
      const term = await tx.term.findUniqueOrThrow({ where: { id: termId }, include: { academicYear: true } });
      await this.log(tx, user, 'EXPORT_RESULTS', rows.length, { termId, classId, format });
      return `results ${found.name} ${term.academicYear.name} term ${term.number}`;
    });
    return download(name, header, rows, format);
  }

  template() {
    return download('students template', ['Admission number', 'First name', 'Surname', 'Sex'], []);
  }

  /** Reads the file and reports what would happen. Nothing is saved. */
  async preview(file: Upload, dto: ImportStudentsFileDto) {
    const table = await this.read(file);
    return this.tenant.run((tx) => this.check(tx, table, dto));
  }

  /** All or nothing: the file is checked again and saved in one transaction. */
  async importStudents(file: Upload, dto: ImportStudentsFileDto, user: AccessPayload) {
    const table = await this.read(file);
    const schoolId = this.cls.get<string>('schoolId');
    const { academicYearId, classId } = dto;
    return this.tenant.run(async (tx) => {
      const report = await this.check(tx, table, dto);
      if (report.invalid || (report.sameNames && dto.allowSameNames !== 'true')) {
        throw new BadRequestException({ message: 'Nothing was imported', ...report });
      }
      const numbers = await admissionNumbers(tx, academicYearId, report.rows);
      const created = await tx.student.createManyAndReturn({
        data: report.rows.map((r, i) => ({
          schoolId,
          admissionNumber: numbers[i],
          firstName: r.firstName,
          lastName: r.lastName,
          sex: r.sex!,
        })),
        select: { id: true, admissionNumber: true, firstName: true, lastName: true },
      });
      await tx.enrolment.createMany({
        data: created.map(({ id }) => ({ schoolId, studentId: id, academicYearId, classId })),
      });
      await this.log(tx, user, 'IMPORT_STUDENTS', created.length, {
        academicYearId, classId, file: file.originalname,
      });
      return { created: created.length, students: created };
    });
  }

  history() {
    return this.tenant.run((tx) => tx.dataTransfer.findMany({ orderBy: { createdAt: 'desc' }, take: 200 }));
  }

  private async read(file: Upload | undefined) {
    if (!file) throw new BadRequestException('Attach the file in a field called "file"');
    return readTable(file.buffer, file.originalname);
  }

  private async check(tx: Tx, table: string[][], { academicYearId, classId, nameOrder }: ImportStudentsFileDto) {
    const year = await tx.academicYear.findUnique({ where: { id: academicYearId } });
    const schoolClass = await tx.schoolClass.findUnique({ where: { id: classId } });
    if (!year || !schoolClass) throw new NotFoundException('Unknown academic year or class');

    const rows = studentRows(table, nameOrder);
    if (!rows.length) throw new BadRequestException('There are no students in the file');
    if (rows.length > MAX_ROWS) throw new BadRequestException(`Import at most ${MAX_ROWS} students at a time`);

    const existing = await tx.student.findMany({
      select: { admissionNumber: true, firstName: true, lastName: true },
    });
    const numbers = new Set(existing.map((s) => s.admissionNumber));
    const nameOf = (s: { firstName: string; lastName: string }) => `${s.firstName} ${s.lastName}`.toLowerCase();
    const names = new Set(existing.map(nameOf));

    const checked = rows.map((row) => {
      const warnings: string[] = [];
      const errors = [...row.errors];
      if (row.admissionNumber) {
        if (numbers.has(row.admissionNumber)) errors.push('Admission number is already used');
        numbers.add(row.admissionNumber);
      } else if (names.has(nameOf(row))) {
        // Importing the same file twice would otherwise register everyone again.
        warnings.push('A student with this name is already registered or appears twice');
      }
      names.add(nameOf(row));
      return { ...row, errors, warnings };
    });
    return {
      total: checked.length,
      invalid: checked.filter((r) => r.errors.length).length,
      sameNames: checked.filter((r) => r.warnings.length).length,
      rows: checked,
    };
  }

  private log(tx: Tx, user: AccessPayload, kind: string, rows: number, details: object) {
    const schoolId = this.cls.get<string>('schoolId');
    return tx.dataTransfer.create({
      data: { schoolId, userId: user.sub, kind, rows, details: JSON.parse(JSON.stringify(details)) },
    });
  }
}