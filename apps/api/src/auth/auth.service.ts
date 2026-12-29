import { BadRequestException, ForbiddenException, Injectable, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import type { AccessPayload, SelectPayload } from './auth.types';
import type { ChangePasswordDto, LoginDto, RefreshDto, SelectSchoolDto } from './auth.dto';
import { normalizePhone } from './credentials';

const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

interface SessionInput {
  userId: string;
  schoolId: string | null;
  roles: string[];
  deviceId?: string | null;
}

@Injectable()
export class AuthService implements OnModuleInit {
  private dummyHash!: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async onModuleInit() {
    this.dummyHash = await argon2.hash(randomBytes(32).toString('hex'));
  }

  async login({ identifier, password, deviceId }: LoginDto) {
    const id = identifier.trim();
    const lower = id.toLowerCase(); // emails and usernames must be stored in lower case
    const user = await this.prisma.auth.user.findFirst({
      where: { OR: [{ email: lower }, { username: lower }, { phone: { in: [id, normalizePhone(id)] } }] },
    });

    // Always verify something, so response time does not reveal whether the account exists.
    const valid = await argon2.verify(user?.passwordHash ?? this.dummyHash, password);
    if (!user || !valid || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Invalid credentials');
    }

    await this.prisma.auth.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

    if (user.isPlatformAdmin) {
      return this.startSession({ userId: user.id, schoolId: null, roles: ['SUPER_ADMIN'], deviceId });
    }

    const memberships = await this.activeMemberships(user.id);
    if (memberships.length === 0) {
      const pending = await this.prisma.auth.schoolUser.count({
        where: { userId: user.id, school: { status: 'PENDING' } },
      });
      throw new ForbiddenException(
        pending ? 'Your school is awaiting approval' : 'No active school membership',
      );
    }

    if (memberships.length === 1) {
      const [m] = memberships;
      return this.startSession({ userId: user.id, schoolId: m.schoolId, roles: m.roles, deviceId });
    }

    const payload: SelectPayload = { sub: user.id, deviceId };
    return {
      selectionToken: await this.jwt.signAsync(payload, { audience: 'select', expiresIn: '5m' }),
      schools: memberships.map((m) => ({ id: m.schoolId, name: m.schoolName, roles: m.roles })),
    };
  }

  async selectSchool({ selectionToken, schoolId }: SelectSchoolDto) {
    let payload: SelectPayload;
    try {
      payload = await this.jwt.verifyAsync<SelectPayload>(selectionToken, { audience: 'select' });
    } catch {
      throw new UnauthorizedException('Selection expired, sign in again');
    }
    await this.assertUserActive(payload.sub);
    const [membership] = await this.activeMemberships(payload.sub, schoolId);
    if (!membership) throw new ForbiddenException('Not a member of this school');

    return this.startSession({
      userId: payload.sub,
      schoolId,
      roles: membership.roles,
      deviceId: payload.deviceId,
    });
  }

  async refresh({ refreshToken }: RefreshDto) {
    const session = await this.findSession(refreshToken);
    if (session.revokedAt) {
      // A used token came back: assume it was stolen and end the whole chain.
      await this.revokeChain(session.id);
      throw new UnauthorizedException('Invalid refresh token');
    }
    if (session.expiresAt <= new Date()) throw new UnauthorizedException('Session expired');

    // Re-check on every refresh, so suspensions take effect within one access token lifetime.
    await this.assertUserActive(session.userId);
    let roles = ['SUPER_ADMIN'];
    if (session.schoolId) {
      const [membership] = await this.activeMemberships(session.userId, session.schoolId);
      if (!membership) throw new UnauthorizedException('Membership no longer active');
      roles = membership.roles;
    } else {
      const user = await this.prisma.auth.user.findUnique({ where: { id: session.userId } });
      if (!user?.isPlatformAdmin) throw new UnauthorizedException('Access removed');
    }

    const nextId = randomUUID();
    // Claim the old token atomically: of two parallel requests, only one can win.
    const claimed = await this.prisma.auth.loginSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { revokedAt: new Date(), replacedById: nextId },
    });
    if (claimed.count !== 1) throw new UnauthorizedException('Invalid refresh token');

    return this.startSession(
      { userId: session.userId, schoolId: session.schoolId, roles, deviceId: session.deviceId },
      nextId,
    );
  }

  async logout({ refreshToken }: RefreshDto) {
    const session = await this.findSession(refreshToken);
    await this.revokeChain(session.id);
  }

  private async assertUserActive(userId: string) {
    const user = await this.prisma.auth.user.findUnique({ where: { id: userId } });
    if (user?.status !== 'ACTIVE') throw new UnauthorizedException('Account not active');
  }

  private async activeMemberships(userId: string, schoolId?: string) {
    const rows = await this.prisma.auth.schoolUser.findMany({
      where: { userId, schoolId, status: 'ACTIVE', school: { status: 'ACTIVE' } },
      include: { school: true, roles: { include: { role: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((m) => ({
      schoolId: m.schoolId,
      schoolName: m.school.name,
      roles: m.roles.map((r) => r.role.code as string),
    }));
  }

  private async startSession(input: SessionInput, sessionId: string = randomUUID()) {
    const secret = randomBytes(32).toString('base64url');
    await this.prisma.auth.loginSession.create({
      data: {
        id: sessionId,
        userId: input.userId,
        schoolId: input.schoolId,
        deviceId: input.deviceId,
        refreshTokenHash: sha256(secret),
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      },
    });
    const payload: AccessPayload = {
      sub: input.userId,
      sid: sessionId,
      schoolId: input.schoolId,
      roles: input.roles,
    };
    return {
      passwordReminder: await this.passwordReminder(input.userId),
      accessToken: await this.jwt.signAsync(payload, { audience: 'access', expiresIn: '15m' }),
      refreshToken: `${sessionId}.${secret}`,
    };
  }

  /** Returns the session only if the caller holds its secret. */
  private async findSession(token: string) {
    const [id, secret] = token.split('.');
    const session =
      UUID.test(id ?? '') && secret
        ? await this.prisma.auth.loginSession.findUnique({ where: { id } })
        : null;
    if (!session || !timingSafeEqual(Buffer.from(sha256(secret)), Buffer.from(session.refreshTokenHash))) {
      throw new UnauthorizedException('Invalid refresh token');
    }
    return session;
  }

  /** Revokes this session and every session rotated from it. */
  private async revokeChain(sessionId: string) {
    await this.prisma.auth.$executeRaw`
      WITH RECURSIVE chain AS (
        SELECT id, replaced_by_id FROM login_sessions WHERE id = ${sessionId}::uuid
        UNION
        SELECT s.id, s.replaced_by_id FROM login_sessions s JOIN chain c ON s.id = c.replaced_by_id
      )
      UPDATE login_sessions SET revoked_at = now()
      WHERE id IN (SELECT id FROM chain) AND revoked_at IS NULL`;
  }

    async changePassword(userId: string, { currentPassword, newPassword }: ChangePasswordDto) {
    const user = await this.prisma.auth.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await argon2.verify(user.passwordHash, currentPassword))) {
      throw new BadRequestException('Current password is wrong');
    }
    await this.prisma.auth.user.update({
      where: { id: userId },
      data: { passwordHash: await argon2.hash(newPassword), mustChangePassword: false },
    });
    // Signs out every device, including this one.
    await this.prisma.auth.loginSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

    async passwordReminder(userId: string) {
    const user = await this.prisma.auth.user.findUniqueOrThrow({
      where: { id: userId },
      select: { mustChangePassword: true },
    });
    return user.mustChangePassword;
  }
}
