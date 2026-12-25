import 'dotenv/config';
import { Test } from '@nestjs/testing';
import { Controller, Get, INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import * as argon2 from 'argon2';
import { randomUUID } from 'crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { AppModule } from '../src/app.module';
import { TenantService } from '../src/prisma/tenant.service';

// Test-only route: proves the guard's school id reaches row-level security.
@Controller('probe')
class ProbeController {
  constructor(private readonly tenant: TenantService) {}
  @Get()
  schools() {
    return this.tenant.run((tx) => tx.school.findMany({ select: { id: true } }));
  }
}

const platform = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.PLATFORM_DATABASE_URL! }),
});

describe('auth (e2e)', () => {
  const tag = randomUUID().slice(0, 8);
  const password = 'correct horse battery';
  const userIds: string[] = [];
  const schoolIds: string[] = [];
  let app: INestApplication;
  let schoolA: string, schoolB: string, outsider: string;

  const post = (path: string, body: object) =>
    request(app.getHttpServer()).post(`/auth/${path}`).send(body);
  const get = (path: string, token: string) =>
    request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token}`);

  async function makeUser(name: string, schools: string[]) {
    const user = await platform.user.create({
      data: { username: `${name}-${tag}`, passwordHash: await argon2.hash(password), fullName: name },
    });
    userIds.push(user.id);
    for (const schoolId of schools) {
      await platform.schoolUser.create({ data: { schoolId, userId: user.id } });
    }
    return user.username!;
  }

  beforeAll(async () => {
    process.env.JWT_ACCESS_SECRET ??= 'test-only-secret';
    for (const name of ['A', 'B', 'C']) {
      const school = await platform.school.create({ data: { code: `${name}-${tag}`, name } });
      schoolIds.push(school.id);
    }
    [schoolA, schoolB, outsider] = schoolIds;
    await makeUser('one', [schoolA]);
    await makeUser('two', [schoolA, schoolB]);

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ProbeController],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await platform.loginSession.deleteMany({ where: { userId: { in: userIds } } });
    await platform.schoolUser.deleteMany({ where: { userId: { in: userIds } } });
    await platform.user.deleteMany({ where: { id: { in: userIds } } });
    await platform.school.deleteMany({ where: { id: { in: schoolIds } } });
    await platform.$disconnect();
  });

  const loginOne = () => post('login', { identifier: `one-${tag}`, password }).expect(200);

  it('rejects a wrong password and an unknown account the same way', async () => {
    const a = await post('login', { identifier: `one-${tag}`, password: 'nope' }).expect(401);
    const b = await post('login', { identifier: `ghost-${tag}`, password: 'nope' }).expect(401);
    expect(a.body.message).toBe(b.body.message);
  });

  it('scopes a single-school user to that school', async () => {
    const { body } = await loginOne();
    const res = await get('/probe', body.accessToken).expect(200);
    expect(res.body).toEqual([{ id: schoolA }]);
  });

  it('makes a multi-school user pick, and only among their own', async () => {
    const { body } = await post('login', { identifier: `two-${tag}`, password }).expect(200);
    expect(body.accessToken).toBeUndefined();
    expect(body.schools).toHaveLength(2);
    await get('/probe', body.selectionToken).expect(401);
    await post('select-school', { selectionToken: body.selectionToken, schoolId: outsider }).expect(403);
    const chosen = await post('select-school', {
      selectionToken: body.selectionToken,
      schoolId: schoolB,
    }).expect(200);
    const res = await get('/probe', chosen.body.accessToken).expect(200);
    expect(res.body).toEqual([{ id: schoolB }]);
  });

  it('requires a token by default', async () => {
    await request(app.getHttpServer()).get('/auth/me').expect(401);
    await request(app.getHttpServer()).get('/probe').expect(401);
  });

  it('rotates refresh tokens and revokes the chain on reuse', async () => {
    const first = (await loginOne()).body.refreshToken;
    const second = (await post('refresh', { refreshToken: first }).expect(200)).body.refreshToken;
    const third = (await post('refresh', { refreshToken: second }).expect(200)).body.refreshToken;
    await post('refresh', { refreshToken: first }).expect(401);
    await post('refresh', { refreshToken: third }).expect(401);
  });

  it('lets only one of two parallel refreshes win', async () => {
    const refreshToken = (await loginOne()).body.refreshToken;
    const results = await Promise.all([
      post('refresh', { refreshToken }),
      post('refresh', { refreshToken }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it('cannot refresh after logout', async () => {
    const { refreshToken } = (await loginOne()).body;
    await post('logout', { refreshToken }).expect(204);
    await post('refresh', { refreshToken }).expect(401);
  });

  it('stops refreshing once the membership is suspended', async () => {
    const username = await makeUser('gone', [schoolA]);
    const { body } = await post('login', { identifier: username, password }).expect(200);
    await platform.schoolUser.updateMany({
      where: { user: { username } },
      data: { status: 'SUSPENDED' },
    });
    await post('refresh', { refreshToken: body.refreshToken }).expect(401);
  });

  it('limits repeated logins for one account', async () => {
    const attempt = () => post('login', { identifier: `brute-${tag}`, password: 'x' });
    for (let i = 0; i < 5; i++) await attempt().expect(401);
    await attempt().expect(429);
  });
});