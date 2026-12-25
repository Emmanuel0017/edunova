import 'dotenv/config';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import * as argon2 from 'argon2';
import { randomUUID } from 'crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, RoleCode } from '../src/generated/prisma/client';
import { AppModule } from '../src/app.module';

const platform = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.PLATFORM_DATABASE_URL! }),
});

describe('academics (e2e)', () => {
  const tag = randomUUID().slice(0, 8);
  const password = 'correct horse battery';
  const userIds: string[] = [];
  const schoolIds: string[] = [];
  let app: INestApplication;
  let adminA: string, adminB: string, teacherA: string, teacherMembership: string;
  let yearId: string, classId: string, subjectId: string;

  const http = () => request(app.getHttpServer());
  const post = (path: string, token: string, body: object) =>
    http().post(`/academics/${path}`).auth(token, { type: 'bearer' }).send(body);
  const get = (path: string, token: string) =>
    http().get(`/academics/${path}`).auth(token, { type: 'bearer' });

  async function makeMember(name: string, schoolId: string, code: RoleCode) {
    const username = `${name}-${tag}`;
    const user = await platform.user.create({
      data: { username, passwordHash: await argon2.hash(password), fullName: name },
    });
    userIds.push(user.id);
    const member = await platform.schoolUser.create({ data: { schoolId, userId: user.id } });
    // Requires `npx prisma db seed` to have run.
    const role = await platform.role.findUniqueOrThrow({ where: { code } });
    await platform.userRole.create({ data: { schoolId, schoolUserId: member.id, roleId: role.id } });
    const res = await http().post('/auth/login').send({ identifier: username, password }).expect(200);
    return { token: res.body.accessToken as string, membershipId: member.id };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();

    for (const name of ['A', 'B']) {
      const school = await platform.school.create({ data: { code: `ac${name}-${tag}`, name } });
      schoolIds.push(school.id);
    }
    adminA = (await makeMember('admina', schoolIds[0], 'SCHOOL_ADMIN')).token;
    adminB = (await makeMember('adminb', schoolIds[1], 'SCHOOL_ADMIN')).token;
    const teacher = await makeMember('teacher', schoolIds[0], 'TEACHER');
    teacherA = teacher.token;
    teacherMembership = teacher.membershipId;
  });

  afterAll(async () => {
    await app.close();
    const where = { schoolId: { in: schoolIds } };
    await platform.teachingAssignment.deleteMany({ where });
    await platform.term.deleteMany({ where });
    await platform.academicYear.deleteMany({ where });
    await platform.schoolClass.deleteMany({ where });
    await platform.subject.deleteMany({ where });
    await platform.userRole.deleteMany({ where });
    await platform.schoolUser.deleteMany({ where });
    await platform.loginSession.deleteMany({ where: { userId: { in: userIds } } });
    await platform.user.deleteMany({ where: { id: { in: userIds } } });
    await platform.school.deleteMany({ where: { id: { in: schoolIds } } });
    await platform.$disconnect();
  });

  const year = {
    name: '2026-2027',
    startDate: '2026-09-07',
    endDate: '2027-07-30',
    terms: [{ number: 1, startDate: '2026-09-07', endDate: '2026-12-11' }],
  };

  it('lets an admin set up a year, class and subject', async () => {
    const y = await post('years', adminA, year).expect(201);
    expect(y.body.terms).toHaveLength(1);
    yearId = y.body.id;
    classId = (await post('classes', adminA, { form: 1, name: '1c' }).expect(201)).body.id;
    subjectId = (await post('subjects', adminA, { code: 'mat', name: 'Mathematics' }).expect(201)).body.id;
  });

  it('rejects duplicates, bad dates and bad forms', async () => {
    await post('classes', adminA, { form: 1, name: '1C' }).expect(409);
    await post('classes', adminA, { form: 5, name: '5A' }).expect(400);
    await post('years', adminA, {
      ...year,
      name: 'bad',
      terms: [{ number: 1, startDate: '2025-01-01', endDate: '2025-02-01' }],
    }).expect(400);
  });

  it('lets a teacher view but not change', async () => {
    await get('classes', teacherA).expect(200);
    await post('classes', teacherA, { form: 2, name: '2A' }).expect(403);
  });

  it('assigns teachers, and only teachers', async () => {
    const body = { academicYearId: yearId, classId, subjectId, schoolUserId: teacherMembership };
    await post('assignments', adminA, body).expect(201);
    const list = await get(`assignments?academicYearId=${yearId}&classId=${classId}`, adminA).expect(200);
    expect(list.body).toHaveLength(1);
    const notTeacher = await platform.schoolUser.findFirstOrThrow({
      where: { schoolId: schoolIds[0], id: { not: teacherMembership } },
    });
    await post('assignments', adminA, { ...body, schoolUserId: notTeacher.id }).expect(400);
  });

  it('keeps each school out of the other', async () => {
    expect((await get('classes', adminB).expect(200)).body).toEqual([]);
    expect((await get('years', adminB).expect(200)).body).toEqual([]);
    // School B cannot attach School A's records, even knowing their ids.
    await post('assignments', adminB, {
      academicYearId: yearId, classId, subjectId, schoolUserId: teacherMembership,
    }).expect(400);
  });
});