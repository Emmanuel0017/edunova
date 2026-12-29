import 'dotenv/config';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import * as argon2 from 'argon2';
import { randomUUID } from 'crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { AppModule } from '../src/app.module';

const make = (url: string) => new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const platform = make(process.env.PLATFORM_DATABASE_URL!);
const authRole = make(process.env.AUTH_DATABASE_URL!);

describe('user management (e2e)', () => {
  const tag = randomUUID().slice(0, 8);
  const password = 'correct horse battery';
  const schoolIds: string[] = [];
  let app: INestApplication;
  let adminA: string, adminB: string;

  const http = () => request(app.getHttpServer());
  const bearer = { type: 'bearer' } as const;
  const login = (identifier: string, secret: string) =>
    http().post('/auth/login').send({ identifier, password: secret });
  const createUser = (token: string, name: string, extra: object = {}) =>
    http()
      .post('/users')
      .auth(token, bearer)
      .send({ fullName: name, username: `${name}-${tag}`, email: `${name}-${tag}@t.test`, roles: ['TEACHER'], ...extra });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();

    // Requires `npx prisma db seed` to have run.
    const role = await platform.role.findUniqueOrThrow({ where: { code: 'SCHOOL_ADMIN' } });
    const tokens: string[] = [];
    for (const key of ['a', 'b']) {
      const school = await platform.school.create({ data: { code: `um${key}-${tag}`, name: key } });
      schoolIds.push(school.id);
      const user = await platform.user.create({
        data: { username: `boss${key}-${tag}`, passwordHash: await argon2.hash(password), fullName: key },
      });
      const member = await platform.schoolUser.create({ data: { schoolId: school.id, userId: user.id } });
      await platform.userRole.create({
        data: { schoolId: school.id, schoolUserId: member.id, roleId: role.id },
      });
      tokens.push((await login(user.username!, password).expect(200)).body.accessToken);
    }
    [adminA, adminB] = tokens;
  });

  afterAll(async () => {
    await app.close();
    const users = { username: { endsWith: tag } };
    await platform.loginSession.deleteMany({ where: { user: users } });
    await platform.userRole.deleteMany({ where: { schoolId: { in: schoolIds } } });
    await platform.schoolUser.deleteMany({ where: { schoolId: { in: schoolIds } } });
    await platform.user.deleteMany({ where: users });
    await platform.school.deleteMany({ where: { id: { in: schoolIds } } });
    await Promise.all([platform.$disconnect(), authRole.$disconnect()]);
  });

  it('creates a teacher who can sign in but cannot manage users', async () => {
    const { body } = await createUser(adminA, 'jane').expect(201);
    const signedIn = await login(body.username, body.temporaryPassword).expect(200);
    await http().get('/users').auth(signedIn.body.accessToken, bearer).expect(403);
    const list = await http().get('/users').auth(adminA, bearer).expect(200);
    expect(list.body).toHaveLength(2);
    expect(JSON.stringify(list.body)).not.toContain('argon2');
  });

  it('rejects a taken username and roles a school cannot grant', async () => {
    await createUser(adminB, 'jane').expect(409);
    await createUser(adminA, 'root', { roles: ['SUPER_ADMIN'] }).expect(400);
    await createUser(adminA, 'sneaky', { isPlatformAdmin: true }).expect(400);
  });

  it('keeps each school away from the other school staff', async () => {
    const { body } = await createUser(adminA, 'mark').expect(201);
    await http().post(`/users/${body.id}/reset-password`).auth(adminB, bearer).expect(404);
    await http().patch(`/users/${body.id}`).auth(adminB, bearer).send({ status: 'ENDED' }).expect(404);
  });

  it('will not reset an account shared with another school', async () => {
    const { body } = await createUser(adminA, 'shared').expect(201);
    const user = await platform.user.findUniqueOrThrow({ where: { username: body.username } });
    await platform.schoolUser.create({ data: { schoolId: schoolIds[1], userId: user.id } });
    await http().post(`/users/${body.id}/reset-password`).auth(adminA, bearer).expect(403);
  });

  it('resets and changes passwords, ending old sessions', async () => {
    const { body } = await createUser(adminA, 'peter').expect(201);
    const old = (await login(body.username, body.temporaryPassword).expect(200)).body;
    const reset = await http().post(`/users/${body.id}/reset-password`).auth(adminA, bearer).expect(200);
    await http().post('/auth/refresh').send({ refreshToken: old.refreshToken }).expect(401);

    const next = (await login(body.username, reset.body.temporaryPassword).expect(200)).body;
    expect(next.passwordReminder).toBe(true);
    await http()
      .post('/auth/change-password')
      .auth(next.accessToken, bearer)
      .send({ currentPassword: reset.body.temporaryPassword, newPassword: 'a much better secret' })
      .expect(204);
    await http().post('/auth/refresh').send({ refreshToken: next.refreshToken }).expect(401);
    const changed = await login(body.username, 'a much better secret').expect(200);
    expect(changed.body.passwordReminder).toBe(false);
  });

  it('suspends a member, but never yourself', async () => {
    const { body } = await createUser(adminA, 'lucy').expect(201);
    const session = (await login(body.username, body.temporaryPassword).expect(200)).body;
    await http().patch(`/users/${body.id}`).auth(adminA, bearer).send({ status: 'SUSPENDED' }).expect(204);
    await http().post('/auth/refresh').send({ refreshToken: session.refreshToken }).expect(401);

    const list = await http().get('/users').auth(adminA, bearer).expect(200);
    const self = list.body.find((m: any) => m.user.username === `bossa-${tag}`);
    await http().patch(`/users/${self.id}`).auth(adminA, bearer).send({ roles: ['TEACHER'] }).expect(400);
  });

  it('cannot create a platform admin, even directly as the auth role', async () => {
    await expect(
      authRole.user.create({ data: { fullName: 'x', passwordHash: 'x', isPlatformAdmin: true } }),
    ).rejects.toThrow();
  });
});