import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { ClsService } from 'nestjs-cls';
import type { AccessPayload } from '../auth/auth.types';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { TenantService } from '../prisma/tenant.service';
import { CreateUserDto, STAFF_ROLES, StaffRole, UpdateUserDto } from './users.dto';
import { temporaryPassword } from '../auth/credentials';


// Never select the whole user: it includes the password hash.
const MEMBER = {
  id: true,
  status: true,
  user: { select: { fullName: true, username: true, email: true, phone: true, lastLoginAt: true } },
  roles: { select: { role: { select: { code: true } } } },
} as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantService,
    private readonly cls: ClsService,
  ) {}

  async list() {
    const members = await this.tenant.run((tx) =>
        tx.schoolUser.findMany({
        // Staff only: students and parents are managed under /students.
        where: { roles: { some: { role: { code: { in: [...STAFF_ROLES] } } } } },
        select: MEMBER,
        orderBy: { user: { fullName: 'asc' } },
      }),
    );
    return members.map(({ roles, ...m }) => ({ ...m, roles: roles.map((r) => r.role.code) }));
  }

  async create({ fullName, username, email, phone, roles }: CreateUserDto) {
    if (!email && !phone) throw new BadRequestException('Give a phone number or an email');
    const schoolId = this.cls.get<string>('schoolId');
    const password = temporaryPassword();
    const passwordHash = await argon2.hash(password);

    // One transaction, so a failure never leaves an account without a school.
    const memberId = await this.prisma.auth.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.school_id', ${schoolId}, true)`;
      const user = await tx.user.create({
        data: {
          fullName: fullName.trim(),
          username: username?.toLowerCase(),
          email: email?.toLowerCase(),
          phone,
          passwordHash: await argon2.hash(password),
          mustChangePassword: true,
        },
      });
      const member = await tx.schoolUser.create({ data: { schoolId, userId: user.id } });
      await this.addRoles(tx, schoolId, member.id, roles);
      return member.id;
    });

     return {
      id: memberId,
      username: username?.toLowerCase() ?? null,
      signInWith: phone ?? email!.toLowerCase(),
      temporaryPassword: password,
    };
  }

  async update(memberId: string, { status, roles }: UpdateUserDto, actor: AccessPayload) {
    const schoolId = this.cls.get<string>('schoolId');
    const member = await this.findMember(memberId);
    const self = member.userId === actor.sub;
    if (self && ((status && status !== 'ACTIVE') || (roles && !roles.includes('SCHOOL_ADMIN')))) {
      throw new BadRequestException('You cannot remove your own admin access');
    }

    await this.tenant.run(async (tx) => {
      if (status) await tx.schoolUser.update({ where: { id: memberId }, data: { status } });
      if (roles) {
        // Only staff roles are replaced; any parent or student role stays.
        await tx.userRole.deleteMany({
          where: { schoolUserId: memberId, role: { code: { in: [...STAFF_ROLES] } } },
        });
        await this.addRoles(tx, schoolId, memberId, roles);
      }
    });

    if (status && status !== 'ACTIVE') await this.revokeSessions(member.userId, schoolId);
  }

  async resetPassword(memberId: string) {
    const { userId } = await this.findMember(memberId);

    // A password is global, so one school must not reset it for a shared or platform account.
    const user = await this.prisma.auth.user.findUniqueOrThrow({
      where: { id: userId },
      select: { isPlatformAdmin: true, memberships: { select: { schoolId: true } } },
    });
    const schoolId = this.cls.get<string>('schoolId');
    if (user.isPlatformAdmin || user.memberships.some((m) => m.schoolId !== schoolId)) {
      throw new ForbiddenException('This account is shared; ask the platform administrator');
    }

    const password = temporaryPassword();
    await this.prisma.auth.user.update({
      where: { id: userId },
      data: { passwordHash: await argon2.hash(password) },
    });
    await this.revokeSessions(userId);
    return { temporaryPassword: password };
  }

  /** Row-level security hides other schools' members, so this is also the ownership check. */
  private async findMember(id: string) {
    const member = await this.tenant.run((tx) => tx.schoolUser.findUnique({ where: { id } }));
    if (!member) throw new NotFoundException();
    return member;
  }

  private async addRoles(tx: Tx, schoolId: string, schoolUserId: string, codes: StaffRole[]) {
    const roles = await tx.role.findMany({ where: { code: { in: codes } } });
    if (roles.length !== codes.length) throw new Error('Roles are missing: run the seed script');
    await tx.userRole.createMany({
      data: roles.map((role) => ({ schoolId, schoolUserId, roleId: role.id })),
    });
  }

  private revokeSessions(userId: string, schoolId?: string) {
    return this.prisma.auth.loginSession.updateMany({
      where: { userId, schoolId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}