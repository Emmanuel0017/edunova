import 'dotenv/config';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import * as argon2 from 'argon2';
import { randomUUID } from 'crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { readSheet } from 'read-excel-file/node';
import { PrismaClient, RoleCode } from '../src/generated/prisma/client';
import { AppModule } from '../src/app.module';

const platform = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.PLATFORM_DATABASE_URL! }),
});

describe('imports and exports (e2e)', () => {
  const tag = randomUUID().slice(0, 8);
  const password = 'correct horse battery';
  const userIds: string[] = [];
  const schoolIds: string[] = [];
  let app: INestApplication;
  let admin: string, teacher: string, adminB: string;
  let yearId: string, classId: string, termId: string;

  const http = () => request(app.getHttpServer());
  const bearer = { type: 'bearer' } as const;
  const upload = (token: string, path: string, csv: string, extra: Record<string, string> = {}) => {
    const req = http().post(path).auth(token, bearer).field('academicYearId', yearId).field('classId', classId);
    for (const [key, value] of Object.entries(extra)) req.field(key, value);
    return req.attach('file', Buffer.from(csv), 'form 1.csv');
  };
  const fetchFile = (token: string, path: string) =>
    http()
      .get(path)
      .auth(token, bearer)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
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
      const school = await platform.school.create({ data: { code: `tr${key}-${tag}`, name: key } });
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
    admin = await signIn('tradmin', schoolId, 'SCHOOL_ADMIN');
    teacher = await signIn('trteacher', schoolId, 'TEACHER');
    adminB = await signIn('tradminb', schoolIds[1], 'SCHOOL_ADMIN');
  });

  afterAll(async () => {
    await app.close();
    const where = { schoolId: { in: schoolIds } };
    await platform.dataTransfer.deleteMany({ where });
    await platform.publication.deleteMany({ where });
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

  it('previews bad rows and saves nothing from a bad file', async () => {
    const csv = 'Admission No,Name,Sex\nA-1,Mary Phiri,F\nA-1,John Banda,10\n';
    const preview = await upload(admin, '/imports/students/preview', csv).expect(200);
    expect(preview.body).toMatchObject({ total: 2, invalid: 1 });
    expect(preview.body.rows[1].errors).toHaveLength(2);
    await upload(admin, '/imports/students', csv).expect(400);
    expect(await platform.student.count({ where: { schoolId: schoolIds[0] } })).toBe(0);
  });

  it('imports, numbering students who have no admission number', async () => {
    const csv = 'Admission number,First name,Surname,Sex\n2026/0007,Mary,Phiri,F\n,John,Banda,M\n,=Ann,Moyo,F\n';
    const res = await upload(admin, '/imports/students', csv).expect(201);
    expect(res.body.students.map((s: any) => s.admissionNumber).sort()).toEqual([
      '2026/0007', '2026/0008', '2026/0009',
    ]);
  });

  it('stops the same file being registered twice by accident', async () => {
    const csv = 'First name,Surname,Sex\nJohn,Banda,M\n';
    const res = await upload(admin, '/imports/students', csv).expect(400);
    expect(res.body.sameNames).toBe(1);
    await upload(admin, '/imports/students', csv, { allowSameNames: 'true' }).expect(201);
  });

  it('exports students as Excel and as safe CSV', async () => {
    const xlsx = await fetchFile(admin, `/exports/students?academicYearId=${yearId}&classId=${classId}`).expect(200);
    const rows = await readSheet(xlsx.body);
    expect(rows).toHaveLength(5);
    expect(rows[0][0]).toBe('Admission number');

    const csv = await fetchFile(admin, '/exports/students?format=csv').expect(200);
    expect(csv.body.toString()).toContain("'=Ann");
  });

  it('exports only published results', async () => {
    const query = `/exports/results?termId=${termId}&classId=${classId}`;
    await http().get(query).auth(admin, bearer).expect(404);
    const user = await platform.user.findFirstOrThrow({ where: { username: `tradmin-${tag}` } });
    await platform.publication.create({
      data: {
        schoolId: schoolIds[0],
        termId,
        classId,
        publishedById: user.id,
        results: {
          level: 'JCE',
          subjects: [{ id: 's1', name: 'Biology' }],
          students: [
            {
              admissionNumber: 'A-9', firstName: 'Mary', lastName: 'Phiri', sex: 'F',
              totals: { s1: 71 }, grades: { s1: 'B' }, average: 71, position: 1,
            },
          ],
        },
      },
    });
    const file = await fetchFile(admin, query).expect(200);
    expect(await readSheet(file.body)).toEqual([
      ['Position', 'Admission number', 'First name', 'Surname', 'Sex', 'Biology', 'Biology grade', 'Average'],
      [1, 'A-9', 'Mary', 'Phiri', 'F', 71, 'B', 71],
    ]);
  });

  it('needs permission, stays within the school and keeps a log', async () => {
    await http().get('/exports/students').auth(teacher, bearer).expect(403);
    await upload(teacher, '/imports/students', 'Name,Sex\nX Y,F\n').expect(403);
    await upload(adminB, '/imports/students', 'Name,Sex\nX Y,F\n').expect(404);
    const other = await fetchFile(adminB, '/exports/students?format=csv').expect(200);
    expect(other.body.toString()).not.toContain('Phiri');

    const log = await http().get('/transfers').auth(admin, bearer).expect(200);
    expect(log.body.map((t: any) => t.kind)).toEqual(
      expect.arrayContaining(['IMPORT_STUDENTS', 'EXPORT_STUDENTS', 'EXPORT_RESULTS']),
    );
  });
});