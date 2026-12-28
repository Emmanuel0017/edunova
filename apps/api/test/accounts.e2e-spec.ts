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

describe('student and parent access (e2e)', () => {
  const tag = randomUUID().slice(0, 8);
  const password = 'correct horse battery';
  const schoolIds: string[] = [];
  const parentPhone = `+2659${Math.floor(10000000 + Math.random() * 89999999)}`;
  let app: INestApplication;
  let admin: string, adminB: string;
  let yearId: string, classId: string, termId: string;
  let first: string, second: string, other: string;

  const http = () => request(app.getHttpServer());
  const bearer = { type: 'bearer' } as const;
  const login = (identifier: string, secret: string) =>
    http().post('/auth/login').send({ identifier, password: secret });
  const post = (token: string, path: string, body: object = {}) =>
    http().post(path).auth(token, bearer).send(body);
  const get = (token: string, path: string) => http().get(path).auth(token, bearer);
  const guardian = (extra: object = {}) => ({
    fullName: 'Grace Banda',
    relationship: 'MOTHER',
    phone: parentPhone,
    ...extra,
  });

  async function staff(name: string, schoolId: string, code: RoleCode) {
    const username = `${name}-${tag}`;
    const user = await platform.user.create({
      data: { username, passwordHash: await argon2.hash(password), fullName: name },
    });
    const member = await platform.schoolUser.create({ data: { schoolId, userId: user.id } });
    // Requires `npx prisma db seed` to have run.
    const role = await platform.role.findUniqueOrThrow({ where: { code } });
    await platform.userRole.create({ data: { schoolId, schoolUserId: member.id, roleId: role.id } });
    return (await login(username, password).expect(200)).body.accessToken as string;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();

    for (const key of ['a', 'b']) {
      const school = await platform.school.create({ data: { code: `AC${key}-${tag}`, name: key } });
      schoolIds.push(school.id);
    }
    const schoolId = schoolIds[0];
    const year = await platform.academicYear.create({
      data: { schoolId, name: '2026-2027', startDate: new Date('2026-09-07'), endDate: new Date('2027-07-30') },
    });
    yearId = year.id;
    termId = (
      await platform.term.create({
        data: { schoolId, academicYearId: yearId, number: 1, startDate: year.startDate, endDate: year.endDate },
      })
    ).id;
    classId = (await platform.schoolClass.create({ data: { schoolId, form: 1, name: '1C' } })).id;

    const ids = [];
    for (const n of [1, 2, 3]) {
      const student = await platform.student.create({
        data: { schoolId, admissionNumber: `ADM/${n}`, firstName: `Child${n}`, lastName: 'Banda', sex: 'F' },
      });
      await platform.enrolment.create({ data: { schoolId, studentId: student.id, academicYearId: yearId, classId } });
      ids.push(student.id);
    }
    [first, second, other] = ids;
    admin = await staff('acadmin', schoolIds[0], 'SCHOOL_ADMIN');
    adminB = await staff('acadminb', schoolIds[1], 'SCHOOL_ADMIN');

    // A published copy, as the publish step would have stored it.
    const row = (id: string, total: number) => ({ id, totals: { s1: total } });
    await platform.publication.create({
      data: {
        schoolId,
        termId,
        classId,
        publishedById: (await platform.user.findFirstOrThrow({ where: { username: `acadmin-${tag}` } })).id,
        results: {
          level: 'JCE',
          subjects: [{ id: 's1', name: 'Biology' }],
          students: [row(first, 71), row(other, 55)],
        },
      },
    });
  });

  afterAll(async () => {
    await app.close();
    const where = { schoolId: { in: schoolIds } };
    const members = await platform.schoolUser.findMany({ where, select: { userId: true } });
    const userIds = members.map((m) => m.userId);
    await platform.publication.deleteMany({ where });
    await platform.studentGuardian.deleteMany({ where });
    await platform.enrolment.deleteMany({ where });
    await platform.student.deleteMany({ where });
    await platform.schoolClass.deleteMany({ where });
    await platform.term.deleteMany({ where });
    await platform.academicYear.deleteMany({ where });
    await platform.userRole.deleteMany({ where });
    await platform.schoolUser.deleteMany({ where });
    await platform.loginSession.deleteMany({ where: { userId: { in: userIds } } });
    await platform.user.deleteMany({ where: { id: { in: userIds } } });
    await platform.school.deleteMany({ where: { id: { in: schoolIds } } });
    await platform.$disconnect();
  });

  it('gives a parent one account for both children, signed in by phone', async () => {
    await post(admin, `/students/${first}/guardians`, guardian({ phone: undefined })).expect(400);
    // Written the local way, stored the international way.
    const local = `0${parentPhone.slice(4)}`;
    const made = await post(admin, `/students/${first}/guardians`, guardian({ phone: local })).expect(201);
    expect(made.body).toMatchObject({ signInWith: parentPhone, existingAccount: false });
    const again = await post(admin, `/students/${second}/guardians`, guardian()).expect(201);
    expect(again.body).toMatchObject({ existingAccount: true, temporaryPassword: null });
    await post(admin, `/students/${second}/guardians`, guardian()).expect(409);

    const { body } = await login(local, made.body.temporaryPassword).expect(200);
    const mine = await get(body.accessToken, '/me/students').expect(200);
    expect(mine.body.map((s: any) => s.firstName)).toEqual(['Child1', 'Child2']);
  });

  it('shows a parent only their own child, and only published results', async () => {
    const reset = await get(admin, `/students/${first}/guardians`).expect(200);
    const next = await post(admin, `/students/${first}/guardians/${reset.body[0].id}/reset-password`).expect(200);
    const token = (await login(parentPhone, next.body.temporaryPassword).expect(200)).body.accessToken;

    const results = await get(token, `/me/students/${first}/results`).expect(200);
    expect(results.body).toHaveLength(1);
    expect(results.body[0]).toMatchObject({ term: 1, className: '1C', classSize: 2, student: { totals: { s1: 71 } } });
    expect(JSON.stringify(results.body)).not.toContain(other);
    expect((await get(token, `/me/students/${second}/results`).expect(200)).body).toEqual([]);
    await get(token, `/me/students/${other}/results`).expect(404);

    for (const path of ['/students', '/users', `/results?termId=${termId}&classId=${classId}`, '/settings']) {
      await get(token, path).expect(403);
    }
  });

  it('creates accounts for a whole class, using admission numbers', async () => {
    const res = await post(admin, '/students/accounts', { academicYearId: yearId, classId }).expect(200);
    expect(res.body.failed).toEqual([]);
    expect(res.body.created).toHaveLength(3);
    const child = res.body.created.find((s: any) => s.studentId === first);
    expect(child.signInWith).toBe(`aca-${tag}.adm-1`);

    const token = (await login(child.signInWith, child.temporaryPassword).expect(200)).body.accessToken;
    const mine = await get(token, '/me/students').expect(200);
    expect(mine.body).toHaveLength(1);
    await get(token, `/me/students/${other}/results`).expect(404);

    const rerun = await post(admin, '/students/accounts', { academicYearId: yearId, classId }).expect(200);
    expect(rerun.body.created).toEqual([]);
    // Staff lists stay staff only.
    expect((await get(admin, '/users').expect(200)).body).toHaveLength(1);
  });

  it('keeps another school out, and refuses a number already used by a student', async () => {
    await post(adminB, `/students/${first}/guardians`, guardian()).expect(404);
    await post(adminB, `/students/${first}/account/reset-password`).expect(404);
    expect((await get(adminB, `/students/${first}/guardians`).expect(200)).body).toEqual([]);
    await platform.student.update({ where: { id: other }, data: { schoolUserId: null } });
    await post(admin, `/students/${other}/account`, { phone: parentPhone }).expect(409);
  });
});