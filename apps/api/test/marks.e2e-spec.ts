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

describe('marks (e2e)', () => {
  const tag = randomUUID().slice(0, 8);
  const password = 'correct horse battery';
  const userIds: string[] = [];
  const schoolIds: string[] = [];
  let app: INestApplication;
  let officer: string, teacher: string, otherTeacher: string, outsider: string;
  let termId: string, yearId: string, subjectId: string, form1: string, form3: string;
  let banda: string, chanza: string, senior: string;
  let ca1: string, exam: string;

  const call = (method: 'get' | 'post' | 'put' | 'delete', path: string, token: string) =>
    request(app.getHttpServer())[method](path).auth(token, { type: 'bearer' });
  const sheet = (token: string, classId = form1) =>
    call('get', `/marksheets?termId=${termId}&classId=${classId}&subjectId=${subjectId}`, token);
  const assessment = (token: string, type: string, number: number, maxScore: number) =>
    call('post', '/assessments', token).send({ termId, classId: form1, subjectId, type, number, maxScore });
  const save = (token: string, id: string, studentId: string, score: number | null, version = 0, absent = false) =>
    call('put', `/assessments/${id}/marks`, token).send({ marks: [{ studentId, score, absent, version }] });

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
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ identifier: username, password })
      .expect(200);
    return { token: res.body.accessToken as string, memberId: member.id };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();

    for (const key of ['a', 'b']) {
      const school = await platform.school.create({ data: { code: `mk${key}-${tag}`, name: key } });
      schoolIds.push(school.id);
    }
    const schoolId = schoolIds[0];
    const dates = { startDate: new Date('2026-09-07'), endDate: new Date('2026-12-11') };
    yearId = (await platform.academicYear.create({ data: { schoolId, name: '2026-2027', ...dates } })).id;
    termId = (await platform.term.create({ data: { schoolId, academicYearId: yearId, number: 1, ...dates } })).id;
    form1 = (await platform.schoolClass.create({ data: { schoolId, form: 1, name: '1A' } })).id;
    form3 = (await platform.schoolClass.create({ data: { schoolId, form: 3, name: '3A' } })).id;
    subjectId = (await platform.subject.create({ data: { schoolId, code: 'MAT', name: 'Maths' } })).id;

    const addStudent = async (lastName: string, classId: string) => {
      const s = await platform.student.create({
        data: { schoolId, admissionNumber: lastName, firstName: 'T', lastName, sex: 'F' },
      });
      await platform.enrolment.create({ data: { schoolId, studentId: s.id, academicYearId: yearId, classId } });
      return s.id;
    };
    banda = await addStudent('Banda', form1);
    chanza = await addStudent('Chanza', form1);
    senior = await addStudent('Senior', form3);

    officer = (await signIn('mkofficer', schoolId, 'EXAM_OFFICER')).token;
    const assigned = await signIn('mkteacher', schoolId, 'TEACHER');
    teacher = assigned.token;
    otherTeacher = (await signIn('mkother', schoolId, 'TEACHER')).token;
    outsider = (await signIn('mkoutsider', schoolIds[1], 'EXAM_OFFICER')).token;
    for (const classId of [form1, form3]) {
      await platform.teachingAssignment.create({
        data: { schoolId, academicYearId: yearId, classId, subjectId, schoolUserId: assigned.memberId },
      });
    }
  });

  afterAll(async () => {
    await app.close();
    const where = { schoolId: { in: schoolIds } };
    await platform.mark.deleteMany({ where });
    await platform.assessment.deleteMany({ where });
    await platform.subjectRegistration.deleteMany({ where });
    await platform.schoolSettings.deleteMany({ where });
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
    await platform.school.deleteMany({ where: { id: { in: schoolIds } } });
    await platform.$disconnect();
  });

  it('lets only the assigned teacher set up and open the sheet', async () => {
    await assessment(otherTeacher, 'CA', 1, 20).expect(403);
    await sheet(otherTeacher).expect(403);
    ca1 = (await assessment(teacher, 'CA', 1, 20).expect(201)).body.id;
    exam = (await assessment(teacher, 'EXAM', 1, 100).expect(201)).body.id;
    await assessment(teacher, 'CA', 1, 20).expect(409);
    await assessment(teacher, 'CA', 4, 20).expect(400);
  });

  it('computes the total once every mark is in', async () => {
    await save(teacher, ca1, banda, 14).expect(200);
    expect((await sheet(teacher).expect(200)).body.students[0].total).toBeNull();
    await save(teacher, exam, banda, 65).expect(200);
    // 14/20 of 40 = 28, plus 65% of 60 = 39.
    expect((await sheet(teacher).expect(200)).body.students[0].total).toBe(67);
  });

  it('refuses to overwrite a change it has not seen, saving nothing', async () => {
    await save(teacher, ca1, banda, 16, 1).expect(200);
    const res = await call('put', `/assessments/${ca1}/marks`, officer)
      .send({
        marks: [
          { studentId: chanza, score: 10, absent: false, version: 0 },
          { studentId: banda, score: 5, absent: false, version: 1 },
        ],
      })
      .expect(409);
    expect(res.body.studentIds).toEqual([banda]);
    const rows = (await sheet(teacher).expect(200)).body.students;
    expect(rows[0].marks.find((m: any) => m.assessmentId === ca1).score).toBe(16);
    expect(rows[1].marks.find((m: any) => m.assessmentId === ca1).score).toBeNull();
  });

  it('rejects scores above the maximum and marks for the wrong class', async () => {
    await save(teacher, ca1, chanza, 21).expect(400);
    await save(teacher, ca1, senior, 10).expect(400);
    await save(teacher, ca1, chanza, 10, 0, true).expect(400);
    await save(teacher, ca1, chanza, null, 0, true).expect(200);
  });

  it('records an absence, clears a mark, and protects assessments with marks', async () => {
    await call('delete', `/assessments/${ca1}`, teacher).expect(409);
    await save(teacher, ca1, chanza, null, 1, false).expect(200);
    const rows = (await sheet(teacher).expect(200)).body.students;
    expect(rows[1].marks.find((m: any) => m.assessmentId === ca1).version).toBe(0);
  });

  it('uses the weight set for the term', async () => {
    await call('put', `/terms/${termId}/ca-weight`, teacher).send({ caWeight: 30 }).expect(403);
    await call('put', `/terms/${termId}/ca-weight`, officer).send({ caWeight: 30 }).expect(204);
    // 16/20 of 30 = 24, plus 65% of 70 = 45.5.
    expect((await sheet(teacher).expect(200)).body.students[0].total).toBe(70);
  });

  it('lists only registered students once subjects are chosen', async () => {
    expect((await sheet(teacher, form3).expect(200)).body.students).toEqual([]);
    await call('put', `/students/${senior}/subjects`, officer)
      .send({ academicYearId: yearId, subjectIds: [subjectId] })
      .expect(204);
    expect((await sheet(teacher, form3).expect(200)).body.students).toHaveLength(1);

    // A school where choice starts in Form 1.
    await platform.schoolSettings.create({ data: { schoolId: schoolIds[0], subjectChoiceFromForm: 1 } });
    expect((await sheet(teacher).expect(200)).body.students).toEqual([]);
    await call('post', '/registrations/class', officer)
      .send({ academicYearId: yearId, classId: form1, subjectIds: [subjectId] })
      .expect(200);
    expect((await sheet(teacher).expect(200)).body.students).toHaveLength(2);
  });

  it('keeps another school out', async () => {
    await sheet(outsider).expect(404);
    await save(outsider, ca1, banda, 1).expect(404);
    await call('delete', `/assessments/${exam}`, outsider).expect(404);
  });
});