import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { TenantService } from '../prisma/tenant.service';
import type { AssignTeacherDto, CreateClassDto, CreateSubjectDto, CreateYearDto } from './academics.dto';

@Injectable()
export class AcademicsService {
  constructor(
    private readonly tenant: TenantService,
    private readonly cls: ClsService,
  ) {}

  // Only used for inserts. Row-level security rejects any other school's id.
  private get schoolId() {
    return this.cls.get<string>('schoolId');
  }

  listYears() {
    return this.tenant.run((tx) =>
      tx.academicYear.findMany({
        include: { terms: { orderBy: { number: 'asc' } } },
        orderBy: { startDate: 'desc' },
      }),
    );
  }

  createYear({ name, startDate, endDate, terms }: CreateYearDto) {
    // ISO dates compare correctly as strings.
    const sorted = [...terms].sort((a, b) => a.number - b.number);
    let previousEnd = '';
    for (const term of sorted) {
      if (term.startDate >= term.endDate) throw new BadRequestException('A term must end after it starts');
      if (term.startDate <= previousEnd) throw new BadRequestException('Terms must not overlap');
      if (term.startDate < startDate || term.endDate > endDate) {
        throw new BadRequestException('Terms must fall inside the academic year');
      }
      previousEnd = term.endDate;
    }
    if (startDate >= endDate) throw new BadRequestException('The year must end after it starts');

    const schoolId = this.schoolId;
    return this.tenant.run(async (tx) => {
      const year = await tx.academicYear.create({
        data: { schoolId, name: name.trim(), startDate: new Date(startDate), endDate: new Date(endDate) },
      });
      await tx.term.createMany({
        data: sorted.map((t) => ({
          schoolId,
          academicYearId: year.id,
          number: t.number,
          startDate: new Date(t.startDate),
          endDate: new Date(t.endDate),
        })),
      });
      return tx.academicYear.findUniqueOrThrow({
        where: { id: year.id },
        include: { terms: { orderBy: { number: 'asc' } } },
      });
    });
  }

  listClasses() {
    return this.tenant.run((tx) => tx.schoolClass.findMany({ orderBy: [{ form: 'asc' }, { name: 'asc' }] }));
  }

  createClass({ form, name }: CreateClassDto) {
    const data = { schoolId: this.schoolId, form, name: name.trim().toUpperCase() };
    return this.tenant.run((tx) => tx.schoolClass.create({ data }));
  }

  listSubjects() {
    return this.tenant.run((tx) => tx.subject.findMany({ orderBy: { name: 'asc' } }));
  }

  createSubject({ code, name }: CreateSubjectDto) {
    const data = { schoolId: this.schoolId, code: code.trim().toUpperCase(), name: name.trim() };
    return this.tenant.run((tx) => tx.subject.create({ data }));
  }

  listAssignments(academicYearId: string, classId: string) {
    return this.tenant.run((tx) =>
      tx.teachingAssignment.findMany({
        where: { academicYearId, classId },
        select: {
          id: true,
          subject: { select: { id: true, code: true, name: true } },
          teacher: { select: { id: true, user: { select: { fullName: true } } } },
        },
        orderBy: { subject: { name: 'asc' } },
      }),
    );
  }

  assignTeacher(dto: AssignTeacherDto) {
    const schoolId = this.schoolId;
    return this.tenant.run(async (tx) => {
      const teacher = await tx.schoolUser.findFirst({
        where: { id: dto.schoolUserId, status: 'ACTIVE', roles: { some: { role: { code: 'TEACHER' } } } },
      });
      if (!teacher) throw new BadRequestException('That person is not an active teacher at this school');
      return tx.teachingAssignment.create({ data: { ...dto, schoolId } });
    });
  }

  async removeAssignment(id: string) {
    const { count } = await this.tenant.run((tx) => tx.teachingAssignment.deleteMany({ where: { id } }));
    if (!count) throw new NotFoundException();
  }
}