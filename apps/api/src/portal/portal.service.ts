import { Injectable, NotFoundException } from '@nestjs/common';
import { TenantService } from '../prisma/tenant.service';

/** What the signed-in student or parent may see. Everything is filtered by their own link. */
const mine = (userId: string) => ({
  OR: [{ account: { userId } }, { guardians: { some: { guardian: { userId } } } }],
});

@Injectable()
export class PortalService {
  constructor(private readonly tenant: TenantService) {}

  async students(userId: string) {
    const rows = await this.tenant.run((tx) =>
      tx.student.findMany({
        where: mine(userId),
        select: {
          id: true,
          admissionNumber: true,
          firstName: true,
          lastName: true,
          enrolments: {
            select: { schoolClass: { select: { name: true } } },
            orderBy: { academicYear: { startDate: 'desc' } },
            take: 1,
          },
        },
        orderBy: { firstName: 'asc' },
      }),
    );
    return rows.map(({ enrolments, ...s }) => ({ ...s, className: enrolments[0]?.schoolClass.name ?? null }));
  }

  /** Published results only, and only this student's row. */
  async results(userId: string, studentId: string) {
    return this.tenant.run(async (tx) => {
      const student = await tx.student.findFirst({ where: { id: studentId, ...mine(userId) } });
      if (!student) throw new NotFoundException();

      // Searches the frozen copies, so a later change of class does not hide old results.
      const found = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM publications
        WHERE results->'students' @> ${JSON.stringify([{ id: studentId }])}::jsonb`;
      const publications = await tx.publication.findMany({
        where: { id: { in: found.map((p) => p.id) } },
        orderBy: { publishedAt: 'desc' },
      });
      const terms = await tx.term.findMany({
        where: { id: { in: publications.map((p) => p.termId) } },
        include: { academicYear: true },
      });
      const classes = await tx.schoolClass.findMany({
        where: { id: { in: publications.map((p) => p.classId) } },
      });

      return publications.map((p) => {
        const term = terms.find((t) => t.id === p.termId)!;
        const { level, subjects, students } = p.results as any;
        return {
          year: term.academicYear.name,
          term: term.number,
          className: classes.find((c) => c.id === p.classId)!.name,
          publishedAt: p.publishedAt,
          level,
          classSize: students.length,
          subjects,
          student: students.find((s: any) => s.id === studentId),
        };
      });
    });
  }
}