import 'dotenv/config';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import * as argon2 from 'argon2';
import { randomUUID } from 'crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, RoleCode } from '../src/generated/prisma/client';
import { AppModule } from '../src/app.module';

const make = (url: string) => new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const platform = make(process.env.PLATFORM_DATABASE_URL!);
const appRole = make(process.env.DATABASE_URL!);

describe('results workflow (e2e)', () => {
  const tag = randomUUID().slice(0, 8);
  const password = 'correct horse battery';
  const userIds: string[] = [];
  const schoolIds: string[] = [];
  let app: INestApplication;
  let officer: string, teacher: string, head: string, outsider: string;
  let termId: string, classId: string, subjectId: string, studentId: string;
  let ca: string, exam: string;

  const call = (method: 'get' | 'post' | 'put', path: string, token: string) =>
    request(app.getHttpServer())[method](path).auth(token, { type: 'bearer' });
  const key = () => ({ termId, classId, subjectId });
  const query = () => `termId=${termId}&classId=${classId}`;
  const act = (path: string, token: string, body: object) => call('post', `/results/${path}`, token).send(body);
  const save = (token: string, id: string, score: number, version: number) =>
    call('put', `/assessments/${id}/marks`, token).send({
      marks: [{ studentId, score, absent: false, version }],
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

    for (const k of ['a', 'b']) {
      const school = await platform.school.create({ data: { code: `rs${k}-${tag}`, name: k } });
      schoolIds.push(school.id);
    }
    const schoolId = schoolIds[0];
    const dates = { startDate: new Date('2026-09-07'), endDate: new Date('2026-12-11') };
    const academicYearId = (
      await platform.academicYear.create({ data: { schoolId, name: '2026-2027', ...dates } })
    ).id;
    termId = (await platform.term.create({ data: { schoolId, academicYearId, number: 1, ...dates } })).id;
    classId = (await platform.schoolClass.create({ data: { schoolId, form: 1, name: '1A' } })).id;
    subjectId = (await platform.subject.create({ data: { schoolId, code: 'MAT', name: 'Maths' } })).id;
    studentId = (
      await platform.student.create({
        data: { schoolId, admissionNumber: '1', firstName: 'Martha', lastName: 'Banda', sex: 'F' },
      })
    ).id;
    await platform.enrolment.create({ data: { schoolId, studentId, academicYearId, classId } });

    officer = (await signIn('rsofficer', schoolId, 'EXAM_OFFICER')).token;
    head = (await signIn('rshead', schoolId, 'HEAD_TEACHER')).token;
    const assigned = await signIn('rsteacher', schoolId, 'TEACHER');
    teacher = assigned.token;
    outsider = (await signIn('rsoutsider', schoolIds[1], 'HEAD_TEACHER')).token;
    await platform.teachingAssignment.create({
      data: { schoolId, academicYearId, classId, subjectId, schoolUserId: assigned.memberId },
    });

    const create = async (type: string, maxScore: number) =>
      (await call('post', '/assessments', teacher).send({ ...key(), type, number: 1, maxScore }).expect(201))
        .body.id as string;
    ca = await create('CA', 20);
    exam = await create('EXAM', 100);
  });

  afterAll(async () => {
    await app.close();
    const where = { schoolId: { in: schoolIds } };
    await platform.gradingScale.deleteMany({ where });
    await platform.publication.deleteMany({ where });
    await platform.resultEvent.deleteMany({ where });
    await platform.resultSheet.deleteMany({ where });
    await platform.mark.deleteMany({ where });
    await platform.markHistory.deleteMany({ where });
    await platform.assessment.deleteMany({ where });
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
    await Promise.all([platform.$disconnect(), appRole.$disconnect()]);
  });

  it('cannot submit with missing marks, or approve before submission', async () => {
    await save(teacher, ca, 13, 0).expect(200);
    await act('sheets/submit', teacher, key()).expect(409);
    await act('sheets/approve', head, key()).expect(409);
  });

  it('locks the sheet once submitted', async () => {
    await save(teacher, exam, 65, 0).expect(200);
    await act('sheets/submit', teacher, key()).expect(204);
    await save(teacher, ca, 20, 1).expect(409);
    await save(officer, ca, 20, 1).expect(409);
    await call('put', `/terms/${termId}/ca-weight`, officer).send({ caWeight: 30 }).expect(409);
    await act('publish', head, { termId, classId }).expect(409);
  });

  it('lets only the head return, approve and publish', async () => {
    await act('sheets/approve', teacher, key()).expect(403);
    await act('sheets/return', head, { ...key(), note: 'Check the CA' }).expect(204);
    await save(teacher, ca, 14, 1).expect(200);
    await act('sheets/submit', teacher, key()).expect(204);
    await act('sheets/approve', head, key()).expect(204);
    await act('publish', teacher, { termId, classId }).expect(403);
    const res = await act('publish', head, { termId, classId }).expect(200);
    expect(res.body).toEqual({ subjects: 1, students: 1 });
    await act('publish', head, { termId, classId }).expect(409);
  });

  it('serves the frozen copy and blocks changes until withdrawn', async () => {
    const res = await call('get', `/results?${query()}`, teacher).expect(200);
    expect(res.body.students[0].totals[subjectId]).toBe(67);
        expect(res.body.students[0].grades[subjectId]).toBe('B');
    expect(res.body.students[0].position).toBe(1);

    // Changing the scale later leaves the published copy alone.
    await call('put', '/grading/JCE', teacher).send({ minimums: [60, 50, 45, 40, 0] }).expect(403);
    await call('put', '/grading/JCE', officer).send({ minimums: [60, 50] }).expect(400);
    await call('put', '/grading/JCE', officer).send({ minimums: [60, 50, 45, 40, 0] }).expect(204);
    const report = await call('get', `/results/students/${studentId}?${query()}`, teacher).expect(200);
    expect(report.body.student.grades[subjectId]).toBe('B');
    await call('get', `/results/students/${studentId}?${query()}`, outsider).expect(404);
    await act('sheets/return', head, { ...key(), note: 'Late change' }).expect(409);
    await act('withdraw', head, { termId, classId, note: 'Correction' }).expect(204);
    await call('get', `/results?${query()}`, teacher).expect(404);
    const progress = await call('get', `/results/progress?${query()}`, head).expect(200);
    expect(progress.body.subjects[0].status).toBe('APPROVED');
  });

  it('records who changed each mark, and the app cannot rewrite it', async () => {
    const res = await call('get', `/results/history?${query()}&subjectId=${subjectId}`, head).expect(200);
    expect(res.body.events.map((e: any) => e.action)).toEqual([
      'SUBMIT', 'RETURN', 'SUBMIT', 'APPROVE', 'PUBLISH', 'WITHDRAW',
    ]);
    expect(res.body.markChanges).toHaveLength(3);
    expect(res.body.markChanges.every((c: any) => c.userId)).toBe(true);
    await expect(
      appRole.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.school_id', ${schoolIds[0]}, true)`;
        await tx.markHistory.deleteMany();
      }),
    ).rejects.toThrow();
  });

  it('keeps another school out', async () => {
    await act('sheets/return', outsider, { ...key(), note: 'x' }).expect(409);
    await act('publish', outsider, { termId, classId }).expect(404);
    await call('get', `/results?${query()}`, outsider).expect(404);
  });
});