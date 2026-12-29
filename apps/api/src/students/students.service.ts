import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { TenantService } from '../prisma/tenant.service';
import { admissionNumbers } from './admission-numbers';
import type { EnrolmentDto, ImportStudentsDto, ListStudentsDto, UpdateStudentDto } from './students.dto';

@Injectable()
export class StudentsService {
  constructor(
    private readonly tenant: TenantService,
    private readonly cls: ClsService,
  ) {}

  list({ academicYearId, classId }: ListStudentsDto) {
    if (classId && !academicYearId) throw new BadRequestException('academicYearId is required with classId');
    return this.tenant.run((tx) =>
      tx.student.findMany({
        where: academicYearId ? { enrolments: { some: { academicYearId, classId } } } : {},
        select: { id: true, admissionNumber: true, firstName: true, lastName: true, sex: true, status: true },
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      }),
    );
  }

  /** All or nothing: one bad row means no student from the batch is saved. */
  import({ academicYearId, classId, students }: ImportStudentsDto) {
    const schoolId = this.cls.get<string>('schoolId');
    return this.tenant.run(async (tx) => {
      const numbers = await admissionNumbers(tx, academicYearId, students);
      const created = await tx.student.createManyAndReturn({
        data: students.map((s, i) => ({
          schoolId,
          admissionNumber: numbers[i],
          firstName: s.firstName.trim(),
          lastName: s.lastName.trim(),
          sex: s.sex,
        })),
        select: { id: true },
      });
      await tx.enrolment.createMany({
        data: created.map(({ id }) => ({ schoolId, studentId: id, academicYearId, classId })),
      });
      return { created: created.length };
    });
  }

  async update(id: string, dto: UpdateStudentDto) {
    const data = { ...dto, firstName: dto.firstName?.trim(), lastName: dto.lastName?.trim() };
    const { count } = await this.tenant.run((tx) => tx.student.updateMany({ where: { id }, data }));
    if (!count) throw new NotFoundException();
  }

  /** Enrols for a new year, or moves the student to another class within a year. */
  async enrol(studentId: string, { academicYearId, classId }: EnrolmentDto) {
    const schoolId = this.cls.get<string>('schoolId');
    await this.tenant.run(async (tx) => {
      const student = await tx.student.findUnique({ where: { id: studentId } });
      if (!student) throw new NotFoundException();
      await tx.enrolment.upsert({
        where: { schoolId_academicYearId_studentId: { schoolId, academicYearId, studentId } },
        update: { classId },
        create: { schoolId, academicYearId, studentId, classId },
      });
    });
  }
}