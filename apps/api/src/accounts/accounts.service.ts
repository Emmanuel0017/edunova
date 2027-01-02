import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { ClsService } from 'nestjs-cls';
import { temporaryPassword } from '../auth/credentials';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { TenantService } from '../prisma/tenant.service';
import type { ClassAccountsDto, GuardianDto, StudentAccountDto } from './accounts.dto';
import { assertFormTeacherOfStudent } from '../academics/class-access';
import type { AccessPayload } from '../auth/auth.types';

interface Person {
  fullName: string;
  username?: string;
  email?: string;
  phone?: string;
}

/** Sign-in accounts for students and their parents. */
@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantService,
    private readonly cls: ClsService,
  ) {}

  async studentAccount(studentId: string, { email, phone }: StudentAccountDto) {
    const { student, schoolCode } = await this.tenant.run(async (tx) => ({
      student: await tx.student.findUnique({ where: { id: studentId } }),
      schoolCode: (await tx.school.findFirstOrThrow()).code,
    }));
    if (!student) throw new NotFoundException();
    if (student.schoolUserId) throw new ConflictException('This student already has an account');
    return this.createForStudent(schoolCode, student, email, phone);
  }

  /** Accounts for everyone in a class who has none, to be printed and handed out. */
  async classAccounts({ academicYearId, classId }: ClassAccountsDto) {
    const { students, schoolCode } = await this.tenant.run(async (tx) => ({
      students: await tx.student.findMany({
        where: { status: 'ACTIVE', schoolUserId: null, enrolments: { some: { academicYearId, classId } } },
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      }),
      schoolCode: (await tx.school.findFirstOrThrow()).code,
    }));

    const created = [];
    const failed = [];
    // Each account is saved on its own, so one clash does not lose the passwords of the others.
    for (const student of students) {
      const who = {
        studentId: student.id,
        admissionNumber: student.admissionNumber,
        name: `${student.firstName} ${student.lastName}`,
      };
      try {
        created.push({ ...who, ...(await this.createForStudent(schoolCode, student)) });
      } catch {
        failed.push(who);
      }
    }
    return { created, failed };
  }

  async resetStudentPassword(studentId: string) {
    const student = await this.tenant.run((tx) => tx.student.findUnique({ where: { id: studentId } }));
    if (!student?.schoolUserId) throw new NotFoundException('This student has no account');
    return this.resetPassword(student.schoolUserId);
  }

  /** Parents' contacts: the form teacher and school leadership only. */
  async guardians(studentId: string, user: AccessPayload) {
    const rows = await this.tenant.run(async (tx) => {
      await assertFormTeacherOfStudent(tx, user, studentId);
      return tx.studentGuardian.findMany({
        where: { studentId },
        select: {
          id: true,
          relationship: true,
          guardian: { select: { user: { select: { fullName: true, email: true, phone: true } } } },
        },
      });
    });
    return rows.map(({ id, relationship, guardian }) => ({ id, relationship, ...guardian.user }));
  }

  /** A parent who already has an account (a second child, or a second school) is linked to it. */
  async addGuardian(studentId: string, { fullName, relationship, email, phone }: GuardianDto) {
    if (!email && !phone) throw new BadRequestException('Give a phone number or an email');
    const student = await this.tenant.run((tx) => tx.student.findUnique({ where: { id: studentId } }));
    if (!student) throw new NotFoundException();
    const schoolId = this.cls.get<string>('schoolId');
    const account = await this.provision(
      { fullName, email, phone },
      'PARENT',
      true,
      async (tx, schoolUserId) => {
        await tx.studentGuardian.create({ data: { schoolId, studentId, schoolUserId, relationship } });
      },
    );
    return {
      signInWith: account.signInWith,
      existingAccount: account.temporaryPassword === null,
      temporaryPassword: account.temporaryPassword,
    };
  }

  async removeGuardian(studentId: string, id: string) {
    const { count } = await this.tenant.run((tx) => tx.studentGuardian.deleteMany({ where: { id, studentId } }));
    if (!count) throw new NotFoundException();
  }

  async resetGuardianPassword(studentId: string, id: string) {
    const link = await this.tenant.run((tx) => tx.studentGuardian.findFirst({ where: { id, studentId } }));
    if (!link) throw new NotFoundException();
    return this.resetPassword(link.schoolUserId);
  }

  private async createForStudent(
    schoolCode: string,
    student: { id: string; admissionNumber: string; firstName: string; lastName: string },
    email?: string,
    phone?: string,
  ) {
    // Many students have neither phone nor email, so they sign in with school code + admission number.
    const username =
      email || phone
        ? undefined
        : `${schoolCode}.${student.admissionNumber}`.toLowerCase().replace(/[^a-z0-9._-]/g, '-');
    const { signInWith, temporaryPassword } = await this.provision(
      { fullName: `${student.firstName} ${student.lastName}`, username, email, phone },
      'STUDENT',
      false,
      async (tx, schoolUserId) => {
        const { count } = await tx.student.updateMany({
          where: { id: student.id, schoolUserId: null },
          data: { schoolUserId },
        });
        if (!count) throw new ConflictException('This student already has an account');
      },
    );
    return { signInWith, temporaryPassword };
  }

  /** Creates the account and its link in one transaction. temporaryPassword is null if it already existed. */
  private async provision(
    { fullName, username, email, phone }: Person,
    roleCode: 'STUDENT' | 'PARENT',
    mayAttach: boolean,
    link: (tx: Tx, schoolUserId: string) => Promise<void>,
  ) {
    const schoolId = this.cls.get<string>('schoolId');
    const lowerEmail = email?.toLowerCase();
    const password = temporaryPassword();
    const passwordHash = await argon2.hash(password);
    const signInWith = (phone ?? lowerEmail ?? username)!;
    const matches = [
      ...(phone ? [{ phone }] : []),
      ...(lowerEmail ? [{ email: lowerEmail }] : []),
      ...(username ? [{ username }] : []),
    ];

    return this.prisma.auth.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.school_id', ${schoolId}, true)`;
      const found = await tx.user.findMany({ where: { OR: matches } });
      if (found.length && (!mayAttach || found.length > 1 || found[0].isPlatformAdmin)) {
        throw new ConflictException('That phone number, email or username is already in use');
      }
      const user =
        found[0] ??
        (await tx.user.create({
          data: { fullName: fullName.trim(), username, email: lowerEmail, phone, passwordHash: await argon2.hash(password), mustChangePassword: true },
        }));

      let member = await tx.schoolUser.findFirst({ where: { schoolId, userId: user.id } });
      if (member && member.status !== 'ACTIVE') {
        throw new ConflictException('This person is suspended at your school');
      }
      member ??= await tx.schoolUser.create({ data: { schoolId, userId: user.id } });

      const role = await tx.role.findUniqueOrThrow({ where: { code: roleCode } });
      await tx.userRole.createMany({
        data: [{ schoolId, schoolUserId: member.id, roleId: role.id }],
        skipDuplicates: true,
      });
      await link(tx, member.id);
      return { signInWith, temporaryPassword: found.length ? null : password };
    });
  }

  private async resetPassword(schoolUserId: string) {
    const schoolId = this.cls.get<string>('schoolId');
    const { userId } = await this.tenant.run((tx) =>
      tx.schoolUser.findUniqueOrThrow({ where: { id: schoolUserId } }),
    );
    const user = await this.prisma.auth.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        isPlatformAdmin: true,
        memberships: { select: { schoolId: true, roles: { select: { role: { select: { code: true } } } } } },
      },
    });
    // Whoever manages students must not be able to take over a staff or shared account.
    const family = user.memberships.every(
      (m) => m.schoolId === schoolId && m.roles.every((r) => r.role.code === 'STUDENT' || r.role.code === 'PARENT'),
    );
    if (user.isPlatformAdmin || !family) {
      throw new ForbiddenException('This account is also used elsewhere; ask the platform administrator');
    }

    const password = temporaryPassword();
    await this.prisma.auth.user.update({
      where: { id: userId },
      data: { passwordHash: await argon2.hash(password) },
    });
    await this.prisma.auth.loginSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { temporaryPassword: password };
  }
}