import { Injectable } from '@nestjs/common';
import { TenantService } from '../prisma/tenant.service';

/** What a school sees about itself. Uses the tenant role, not the platform role. */
@Injectable()
export class SchoolService {
  constructor(private readonly tenant: TenantService) {}

  subscription() {
    return this.tenant.run(async (tx) => {
      const school = await tx.school.findFirstOrThrow();
      const plan = await tx.plan.findUniqueOrThrow({ where: { code: school.plan } });
      const activeStudents = await tx.student.count({ where: { status: 'ACTIVE' } });
      return {
        name: school.name,
        code: school.code,
        status: school.status,
        plan: plan.name,
        billingPeriod: school.billingPeriod,
        trialEndsAt: school.plan === 'TRIAL' ? school.trialEndsAt : null,
        pricePerStudentTerm: plan.pricePerStudentTerm,
        activeStudents,
        estimatedPerTerm: activeStudents * plan.pricePerStudentTerm,
      };
    });
  }
}