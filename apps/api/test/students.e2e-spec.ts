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

describe('students (e2e)', () => {
  const tag = randomUUID().slice(0, 8);
  const password = 'correct horse battery';
  const userIds: string[] = [];
  const schoolIds: string[] = [];
  let app: INestApplication;
  let adminA: string, adminB: string, teacherA: string;
  let yearId: string, class1C: string, class1X: string;

  const http = () => request(app.getHttpServer());
  const bearer = { type: 'bearer' } as const;
  const list = (token: string, query = '') => http().get(`/students${query}`).auth(token, bearer);
  const importStudents = (token: string, students: object[], classId = class1C) =>
    http().post('/students/import').auth(token, bearer).send({ academicYearId: yearId, classId, students });
  const student = (n: number, extra: object = {}) => ({
    admissionNumber: `adm-${n}`,
    firstName: `First${n}`,
    lastName: `Last${n}`,
    sex: n % 2 ? 'F' : 'M',
    ...extra,
  });

  async function signIn(name: string, schoolId: string, code: RoleCode) {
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
    return res.body.accessToken as string;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();

    for (const key of ['a', 'b']) {
      const school = await platform.school.create({ data: { code: `st${key}-${tag}`, name: key } });
      schoolIds.push(school.id);
    }
    const schoolId = schoolIds[0];
    const year = await platform.academicYear.create({
      data: { schoolId, name: '2026-2027', startDate: new Date('2026-09-07'), endDate: new Date('2027-07-30') },
    });
    yearId = year.id;
    class1C = (await platform.schoolClass.create({ data: { schoolId, form: 1, name: '1C' } })).id;
    class1X = (await platform.schoolClass.create({ data: { schoolId, form: 1, name: '1X' } })).id;
    adminA = await signIn('stadmina', schoolIds[0], 'SCHOOL_ADMIN');
    adminB = await signIn('stadminb', schoolIds[1], 'SCHOOL_ADMIN');
    teacherA = await signIn('stteacher', schoolIds[0], 'TEACHER');
    // Teachers see only their own classes.
    const teacher = await platform.schoolUser.findFirstOrThrow({
      where: { schoolId, user: { username: `stteacher-${tag}` } },
    });
    await platform.formTeacher.create({
      data: { schoolId, academicYearId: yearId, classId: class1C, schoolUserId: teacher.id },
    });
  });

  afterAll(async () => {
    await app.close();
    const where = { schoolId: { in: schoolIds } };
    await platform.formTeacher.deleteMany({ where });
    await platform.enrolment.deleteMany({ where });
    await platform.student.deleteMany({ where });
    await platform.schoolClass.deleteMany({ where });
    await platform.academicYear.deleteMany({ where });
    await platform.userRole.deleteMany({ where });
    await platform.schoolUser.deleteMany({ where });
    await platform.loginSession.deleteMany({ where: { userId: { in: userIds } } });
    await platform.user.deleteMany({ where: { id: { in: userIds } } });
    await platform.school.deleteMany({ where: { id: { in: schoolIds } } });
    await platform.$disconnect();
  });

  it('imports a class list that a teacher can read but not change', async () => {
    const res = await importStudents(adminA, [student(1), student(2)]).expect(201);
    expect(res.body).toEqual({ created: 2 });
    const rows = await list(teacherA, `?academicYearId=${yearId}&classId=${class1C}`).expect(200);
    expect(rows.body.map((s: any) => s.admissionNumber)).toEqual(['ADM-1', 'ADM-2']);
    await importStudents(teacherA, [student(9)]).expect(403);
  });

  it('saves nothing when any row is bad', async () => {
    await importStudents(adminA, [student(3), student(1)]).expect(409);
    await importStudents(adminA, [student(4), student(5, { sex: 'X' })]).expect(400);
    expect((await list(adminA).expect(200)).body).toHaveLength(2);
  });

  it('moves a student to another class', async () => {
    const [first] = (await list(adminA).expect(200)).body;
    await http()
      .put(`/students/${first.id}/enrolment`)
      .auth(adminA, bearer)
      .send({ academicYearId: yearId, classId: class1X })
      .expect(204);
    const in1C = await list(adminA, `?academicYearId=${yearId}&classId=${class1C}`).expect(200);
    const in1X = await list(adminA, `?academicYearId=${yearId}&classId=${class1X}`).expect(200);
    expect([in1C.body.length, in1X.body.length]).toEqual([1, 1]);
  });

  it('updates status, and rejects null', async () => {
    const [first] = (await list(adminA).expect(200)).body;
    const patch = (body: object) => http().patch(`/students/${first.id}`).auth(adminA, bearer).send(body);
    await patch({ status: 'TRANSFERRED' }).expect(204);
    await patch({ lastName: null }).expect(400);
  });

  it('keeps each school out of the other', async () => {
    const [first] = (await list(adminA).expect(200)).body;
    expect((await list(adminB).expect(200)).body).toEqual([]);
    await http().patch(`/students/${first.id}`).auth(adminB, bearer).send({ sex: 'M' }).expect(404);
    // School B cannot enrol into School A's class, even knowing the ids.
    await importStudents(adminB, [student(7)]).expect(400);
    expect((await list(adminB).expect(200)).body).toEqual([]);
  });
});