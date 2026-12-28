import { BadRequestException, Injectable } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import type { Tx } from '../prisma/prisma.service';
import { TenantService } from '../prisma/tenant.service';
import { DEFAULT_MINIMUMS, GRADES, Level, validMinimums } from './grading';

@Injectable()
export class GradingService {
  constructor(
    private readonly tenant: TenantService,
    private readonly cls: ClsService,
  ) {}

  async minimums(tx: Tx, level: Level) {
    const row = await tx.gradingScale.findFirst({ where: { level } });
    return row?.minimums ?? DEFAULT_MINIMUMS[level];
  }

  list() {
    return this.tenant.run(async (tx) => {
      const rows = await tx.gradingScale.findMany();
      return (Object.keys(GRADES) as Level[]).map((level) => {
        const row = rows.find((r) => r.level === level);
        return {
          level,
          grades: GRADES[level],
          minimums: row?.minimums ?? DEFAULT_MINIMUMS[level],
          isDefault: !row,
        };
      });
    });
  }

  async save(level: Level, minimums: number[]) {
    if (!validMinimums(level, minimums)) {
      throw new BadRequestException(
        `Give ${GRADES[level].length} falling minimum marks, one per grade, ending at 0`,
      );
    }
    const schoolId = this.cls.get<string>('schoolId');
    await this.tenant.run((tx) =>
      tx.gradingScale.upsert({
        where: { schoolId_level: { schoolId, level } },
        update: { minimums },
        create: { schoolId, level, minimums },
      }),
    );
  }
}