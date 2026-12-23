import 'dotenv/config';
import { randomUUID } from 'crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../prisma/src/generated/prisma/client';
// import { PrismaClient } from '../src/generated/prisma/client';

const make = (url: string) => new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const platform = make(process.env.PLATFORM_DATABASE_URL!);
const app = make(process.env.DATABASE_URL!);
const asTenant = <T>(schoolId: string, fn: (tx: any) => Promise<T>) =>
  app.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.school_id', ${schoolId}, true)`;
    return fn(tx);
  });

describe('tenant isolation (row-level security)', () => {
  const tag = randomUUID().slice(0, 8);
  let schoolA: string, schoolB: string, userA: string, userB: string;

  beforeAll(async () => {
    const a = await platform.school.create({ data: { code: `a-${tag}`, name: 'School A' } });
    const b = await platform.school.create({ data: { code: `b-${tag}`, name: 'School B' } });
    const ua = await platform.user.create({ data: { email: `a-${tag}@t.test`, passwordHash: 'x', fullName: 'A' } });
    const ub = await platform.user.create({ data: { email: `b-${tag}@t.test`, passwordHash: 'x', fullName: 'B' } });
    await platform.schoolUser.create({ data: { schoolId: a.id, userId: ua.id } });
    await platform.schoolUser.create({ data: { schoolId: b.id, userId: ub.id } });
    schoolA = a.id; schoolB = b.id; userA = ua.id; userB = ub.id;
  });

  afterAll(async () => {
    await platform.schoolUser.deleteMany({ where: { schoolId: { in: [schoolA, schoolB] } } });
    await platform.user.deleteMany({ where: { id: { in: [userA, userB] } } });
    await platform.school.deleteMany({ where: { id: { in: [schoolA, schoolB] } } });
    await Promise.all([platform.$disconnect(), app.$disconnect()]);
  });

  it('sees only its own memberships', async () => {
    expect(await asTenant(schoolA, (tx) => tx.schoolUser.count())).toBe(1);
  });

  it('cannot read another school by filtering for it', async () => {
    const rows = await asTenant(schoolA, (tx) => tx.schoolUser.findMany({ where: { schoolId: schoolB } }));
    expect(rows).toHaveLength(0);
  });

  it('cannot see another school or its users', async () => {
    expect(await asTenant(schoolA, (tx) => tx.school.findMany())).toHaveLength(1);
    expect(await asTenant(schoolA, (tx) => tx.user.findUnique({ where: { id: userB } }))).toBeNull();
  });

  it('cannot write into another school', async () => {
    await expect(
      asTenant(schoolA, (tx) => tx.schoolUser.create({ data: { schoolId: schoolB, userId: userA } })),
    ).rejects.toThrow();
  });

  it('returns nothing when no tenant is set (fails closed)', async () => {
    expect(await app.schoolUser.count()).toBe(0);
  });
});