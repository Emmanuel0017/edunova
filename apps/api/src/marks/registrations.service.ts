import { Injectable, NotFoundException } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { TenantService } from '../prisma/tenant.service';
import type { RegisterClassDto, SettingsDto, StudentSubjectsDto } from './marks.dto';

@Injectable()
export class RegistrationsService {
  constructor(
    private readonly tenant: TenantService,
    private readonly cls: ClsService,
  ) {}

  async getSettings() {
    const row = await this.tenant.run((tx) => tx.schoolSettings.findFirst());
    return { subjectChoiceFromForm: row?.subjectChoiceFromForm ?? 3 };
  }

  async saveSettings({ subjectChoiceFromForm }: SettingsDto) {
    const schoolId = this.cls.get<string>('schoolId');
    await this.tenant.run((tx) =>
      tx.schoolSettings.upsert({
        where: { schoolId },
        update: { subjectChoiceFromForm },
        create: { schoolId, subjectChoiceFromForm },
      }),
    );
  }

  /** Adds the subjects to everyone in a class, for the compulsory ones. */
  registerClass({ academicYearId, classId, subjectIds }: RegisterClassDto) {
    const schoolId = this.cls.get<string>('schoolId');
    return this.tenant.run(async (tx) => {
      const enrolled = await tx.enrolment.findMany({ where: { academicYearId, classId } });
      const { count } = await tx.subjectRegistration.createMany({
        data: enrolled.flatMap(({ studentId }) =>
          subjectIds.map((subjectId) => ({ schoolId, academicYearId, studentId, subjectId })),
        ),
        skipDuplicates: true,
      });
      return { added: count };
    });
  }

  async setStudentSubjects(studentId: string, { academicYearId, subjectIds }: StudentSubjectsDto) {
    const schoolId = this.cls.get<string>('schoolId');
    await this.tenant.run(async (tx) => {
      if (!(await tx.student.findUnique({ where: { id: studentId } }))) throw new NotFoundException();
      await tx.subjectRegistration.deleteMany({ where: { studentId, academicYearId } });
      await tx.subjectRegistration.createMany({
        data: subjectIds.map((subjectId) => ({ schoolId, academicYearId, studentId, subjectId })),
      });
    });
  }
}