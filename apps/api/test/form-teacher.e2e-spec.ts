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

describe('form teachers and class limits (e2e)', () => {
  const tag = randomUUID().slice(0, 8);
  const password = 'correct horse battery';
  const userIds: string[] = [];
  let schoolId: string, app: INestApplication;
  let admin: string, form: string, maths: string, stranger: string, formMemberId: string;
  let yearId: string, termId: string, class1C: string, class1X: string, subjectId: string;
  let child: string;

  const http = () => request(app.getHttpServer());
  const bearer = { type: 'bearer' } as const;
  const get = (token: string, path: string) => http().get(path).auth(token, bearer);

  async function signIn(name: string, code: RoleCode) {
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
    return { token: res.body.accessToken as string, memberId: member.id };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();

    schoolId = (await platform.school.create({ data: { code: `ft-${tag}`, name: 'ft' } })).id;
    const year = await platform.academicYear.create({
      data: { schoolId, name: '2026-2027', startDate: new Date('2026-09-07'), endDate: new Date('2027-07-30') },
    });
    yearId = year.id;
    termId = (
      await platform.term.create({
        data: { schoolId, academicYearId: yearId, number: 1, startDate: year.startDate, endDate: year.endDate },
      })
    ).id;
    class1C = (await platform.schoolClass.create({ data: { schoolId, form: 1, name: '1C' } })).id;
    class1X = (await platform.schoolClass.create({ data: { schoolId, form: 1, name: '1X' } })).id;
    subjectId = (await platform.subject.create({ data: { schoolId, code: 'BIO', name: 'Biology' } })).id;
    for (const [classId, n] of [[class1C, 1], [class1X, 2]] as const) {
      const student = await platform.student.create({
        data: { schoolId, admissionNumber: `F-${n}`, firstName: `Kid${n}`, lastName: 'Banda', sex: 'M' },
      });
      await platform.enrolment.create({ data: { schoolId, studentId: student.id, academicYearId: yearId, classId } });
      if (n === 1) child = student.id;
    }

    admin = (await signIn('ftadmin', 'SCHOOL_ADMIN')).token;
    ({ token: form, memberId: formMemberId } = await signIn('ftform', 'TEACHER'));
    const teaching = await signIn('ftmaths', 'TEACHER');
    maths = teaching.token;
    await platform.teachingAssignment.create({
      data: { schoolId, academicYearId: yearId, classId: class1C, subjectId, schoolUserId: teaching.memberId },
    });
    stranger = (await signIn('ftstranger', 'TEACHER')).token;

    await platform.publication.create({
      data: {
        schoolId, termId, classId: class1C, publishedById: userIds[0],
        results: { level: 'JCE', subjects: [], students: [] },
      },
    });
  });

  afterAll(async () => {
    await app.close();
    const where = { schoolId };
    await platform.dataTransfer.deleteMany({ where });
    await platform.publication.deleteMany({ where });
    await platform.formTeacher.deleteMany({ where });
    await platform.teachingAssignment.deleteMany({ where });
    await platform.enrolment.deleteMany({ where });
    await platform.student.deleteMany({ where });
    await platform.subject.deleteMany({ where });
    await platform.schoolClass.deleteMany({ where });
    await platform.term.deleteMany({ where });
    await platform.academicYear.deleteMany({ where });
    await platform.userRole.deleteMany({ where });
    await platform.schoolUser.deleteMany({ where });
    await platform.loginSession.deleteMany({ where: { userId: { in: userIds } } });
    await platform.user.deleteMany({ where: { id: { in: userIds } } });
    await platform.school.deleteMany({ where: { id: schoolId } });
    await platform.$disconnect();
  });

  it('lets only an admin name the form teacher, who must be a teacher', async () => {
    const put = (token: string, schoolUserId: string) =>
      http().put(`/academics/classes/${class1C}/form-teacher`).auth(token, bearer)
        .send({ academicYearId: yearId, schoolUserId });
    await put(form, formMemberId).expect(403);
    await put(admin, randomUUID()).expect(400);
    await put(admin, formMemberId).expect(204);
    await put(admin, formMemberId).expect(204);
    const mine = await get(form, '/academics/my-classes').expect(200);
    expect(mine.body).toMatchObject([{ className: '1C', formTeacher: true, subjects: [] }]);
  });

  it('limits teachers to their own classes', async () => {
    const names = async (token: string, query = '') =>
      (await get(token, `/students${query}`).expect(200)).body.map((s: any) => s.firstName);
    expect(await names(admin)).toHaveLength(2);
    expect(await names(form)).toEqual(['Kid1']);
    expect(await names(maths)).toEqual(['Kid1']);
    expect(await names(stranger)).toEqual([]);
    await get(form, `/students?academicYearId=${yearId}&classId=${class1X}`).expect(403);

    const results = `/results?termId=${termId}&classId=${class1C}`;
    await get(maths, results).expect(200);
    await get(stranger, results).expect(403);
  });

  it('gives the form teacher every sheet, parents and exports for that class only', async () => {
    const sheet = `/marksheets?termId=${termId}&classId=${class1C}&subjectId=${subjectId}`;
    await get(form, sheet).expect(200);
    await get(stranger, sheet).expect(403);
    await http().post('/assessments').auth(form, bearer)
      .send({ termId, classId: class1C, subjectId, type: 'CA', number: 1, maxScore: 20 }).expect(403);

    await get(form, `/students/${child}/guardians`).expect(200);
    await get(maths, `/students/${child}/guardians`).expect(403);

    const own = `academicYearId=${yearId}&classId=${class1C}`;
    await get(form, `/exports/students?${own}&format=csv`).expect(200);
    await get(form, `/exports/results?termId=${termId}&classId=${class1C}&format=csv`).expect(200);
    await get(form, '/exports/students').expect(403);
    await get(maths, `/exports/students?${own}`).expect(403);
  });
});