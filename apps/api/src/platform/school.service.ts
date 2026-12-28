import { Injectable } from '@nestjs/common';
import { TenantService } from '../prisma/tenant.service';
import { ANNUAL_DISCOUNT_PERCENT, PAYMENT_GRACE_DAYS, quote } from './billing';

/** What a school sees about itself. Uses the tenant role, not the platform role. */
@Injectable()
export class SchoolService {
  constructor(private readonly tenant: TenantService) {}

  subscription() {
    return this.tenant.run(async (tx) => {
      const school = await tx.school.findFirstOrThrow();
      const plan = await tx.plan.findUniqueOrThrow({ where: { code: school.plan } });
      const activeStudents = await tx.student.count({ where: { status: 'ACTIVE' } });
      // During the trial, show what Standard would cost afterwards.
      const priced =
        school.plan === 'TRIAL' ? await tx.plan.findUniqueOrThrow({ where: { code: 'STANDARD' } }) : plan;
      return {
        name: school.name,
        code: school.code,
        status: school.status,
        plan: plan.name,
        billingPeriod: school.billingPeriod,
        trialEndsAt: school.plan === 'TRIAL' ? school.trialEndsAt : null,
        activeStudents,
        paymentGraceDays: PAYMENT_GRACE_DAYS,
        quote: {
          plan: priced.name,
          pricePerStudentTerm: priced.pricePerStudentTerm,
          annualDiscountPercent: ANNUAL_DISCOUNT_PERCENT,
          ...quote(priced.pricePerStudentTerm, activeStudents),
        },
      };
    });
  }
}