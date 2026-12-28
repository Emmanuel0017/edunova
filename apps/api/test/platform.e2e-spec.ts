import 'dotenv/config';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import * as argon2 from 'argon2';
import { randomUUID } from 'crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { AppModule } from '../src/app.module';

const platform = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.PLATFORM_DATABASE_URL! }),
});

describe('school onboarding (e2e)', () => {
  const tag = randomUUID().slice(0, 8);
  const password = 'correct horse battery';
  let app: INestApplication;
  let owner: string, pendingId: string;

  const http = () => request(app.getHttpServer());
  const bearer = { type: 'bearer' } as const;
  const login = (identifier: string, secret = password) =>
    http().post('/auth/login').send({ identifier, password: secret });
  const admin = (method: 'get' | 'post' | 'patch', path: string) =>
    http()[method](`/platform/schools${path}`).auth(owner, bearer);
  const phone = () => `+265${Math.floor(100000000 + Math.random() * 900000000)}`;
  const details = (name: string) => ({
    schoolName: `${name} ${tag}`,
    district: 'Zomba',
    adminName: name,
    username: `${name}-${tag}`,
    email: `${name}-${tag}@t.test`,
    phone: phone(),
  });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    await platform.user.create({
      data: {
        username: `owner-${tag}`,
        passwordHash: await argon2.hash(password),
        fullName: 'Owner',
        isPlatformAdmin: true,
      },
    });
    owner = (await login(`owner-${tag}`).expect(200)).body.accessToken;
  });

  afterAll(async () => {
    await app.close();
    const where = { school: { name: { endsWith: tag } } };
    const users = { username: { endsWith: tag } };
    await platform.loginSession.deleteMany({ where: { user: users } });
    await platform.userRole.deleteMany({ where: { schoolUser: where } });
    await platform.schoolUser.deleteMany({ where });
    await platform.user.deleteMany({ where: users });
    await platform.school.deleteMany({ where: { name: { endsWith: tag } } });
    await platform.$disconnect();
  });

  it('publishes the price list', async () => {
    const { body } = await http().get('/public/plans').expect(200);
    expect(body.map((p: any) => [p.code, p.pricePerStudentTerm, p.registrationFee])).toEqual([
      ['TRIAL', 0, 20000],
      ['STANDARD', 700, 0],
      ['PREMIUM', 2000, 0],
    ]);
  });

  it('registers a pending school that cannot sign in yet', async () => {
    const dto = { ...details('mbuya'), password, billingPeriod: 'YEAR' };
    await http().post('/public/schools').send({ ...dto, status: 'ACTIVE' }).expect(400);
    const res = await http().post('/public/schools').send(dto).expect(201);
    expect(res.body.registrationFee).toBe(20000);
    await http().post('/public/schools').send(dto).expect(409);
    const denied = await login(dto.username).expect(403);
    expect(denied.body.message).toBe('Your school is awaiting approval');
    const list = await admin('get', '?status=PENDING').expect(200);
    pendingId = list.body.find((s: any) => s.name === dto.schoolName).id;
    expect(JSON.stringify(list.body)).not.toContain('argon2');
  });

  it('approves only once the fee is paid, then starts the trial', async () => {
    await admin('post', `/${pendingId}/approve`).send({}).expect(409);
    await admin('post', `/${pendingId}/registration-fee`).send({ reference: 'MP123' }).expect(204);
    await admin('post', `/${pendingId}/approve`).send({}).expect(204);
    const { body } = await login(`mbuya-${tag}`).expect(200);
    const sub = await http().get('/school/subscription').auth(body.accessToken, bearer).expect(200);
    expect(sub.body).toMatchObject({ status: 'ACTIVE', billingPeriod: 'YEAR', estimatedPerTerm: 0 });
    expect(sub.body.trialEndsAt).not.toBeNull();
    // A school admin is not a platform admin.
    await http().get('/platform/schools').auth(body.accessToken, bearer).expect(403);
  });

  it('lets the owner create an active pilot school with the fee waived', async () => {
    const res = await admin('post', '').send({ ...details('pilot'), waiveFee: true }).expect(201);
    await login(res.body.username, res.body.temporaryPassword).expect(200);
  });

  it('refuses a plan that is not on sale, and suspension ends sessions', async () => {
    const session = (await login(`mbuya-${tag}`).expect(200)).body;
    await admin('patch', `/${pendingId}`).send({ plan: 'PREMIUM' }).expect(400);
    await admin('patch', `/${pendingId}`).send({ plan: 'STANDARD' }).expect(204);
    await admin('patch', `/${pendingId}`).send({ status: 'SUSPENDED' }).expect(204);
    await http().post('/auth/refresh').send({ refreshToken: session.refreshToken }).expect(401);
    await login(`mbuya-${tag}`).expect(403);
  });
});