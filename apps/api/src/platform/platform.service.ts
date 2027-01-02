import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { randomBytes } from 'crypto';
import { normalizePhone, temporaryPassword } from '../auth/credentials';
import type { SchoolStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { ApproveDto, CreateSchoolDto, NewSchoolDto, UpdateSchoolDto } from './platform.dto';

const TRIAL_DAYS = 120; // about one term; override when approving

const trialEnd = (given?: string) =>
  given ? new Date(given) : new Date(Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000);

/** e.g. "Zomba Catholic Secondary" -> ZCS-4F2A */
const schoolCode = (name: string) => {
  const initials = name.replace(/[^a-zA-Z ]/g, '').split(' ').map((w) => w[0]).join('');
  return `${initials.slice(0, 4).toUpperCase() || 'SCH'}-${randomBytes(2).toString('hex').toUpperCase()}`;
};

/** The only module that uses the platform database role, which sees every school. */
@Injectable()
export class PlatformService {
  constructor(private readonly prisma: PrismaService) {}

  async plans() {
    const plans = await this.prisma.platform.plan.findMany({ orderBy: { pricePerStudentTerm: 'asc' } });
    return plans.map((p) => ({ ...p, comingSoon: !p.isAvailable }));
  }

  /** Public sign-up. The password is issued when the school is approved. */
  async register(dto: NewSchoolDto) {
    await this.createSchool(dto, temporaryPassword(), { status: 'PENDING' });
    const { registrationFee } = await this.prisma.platform.plan.findUniqueOrThrow({
      where: { code: 'TRIAL' },
    });
    return {
      message: 'Registration received. You will be given a password once the school is approved.',
      registrationFee,
    };
  }

  /** Created by the platform admin, so it is active straight away. */
  async createByAdmin({ waiveFee, trialEndsAt, ...dto }: CreateSchoolDto) {
    const password = temporaryPassword();
    const school = await this.createSchool(dto, password, {
      status: 'ACTIVE',
      approvedAt: new Date(),
      trialEndsAt: trialEnd(trialEndsAt),
      registrationFeeWaived: waiveFee ?? false,
    });
    return {
      id: school.id,
      code: school.code,
      signInWith: dto.email.toLowerCase(),
      temporaryPassword: password,
    };
  }

  list(status?: SchoolStatus) {
    return this.prisma.platform.school.findMany({
      where: { status },
      orderBy: { createdAt: 'desc' },
      include: {
        // The school's contacts, without password hashes.
        members: {
          where: { roles: { some: { role: { code: 'SCHOOL_ADMIN' } } } },
          select: { user: { select: { fullName: true, username: true, email: true, phone: true } } },
        },
        _count: { select: { students: { where: { status: 'ACTIVE' } } } },
      },
    });
  }

  async recordFee(id: string, reference: string) {
    await this.find(id);
    await this.prisma.platform.school.update({
      where: { id },
      data: { registrationFeePaidAt: new Date(), registrationFeeRef: reference },
    });
  }

  async approve(id: string, { waiveFee, trialEndsAt }: ApproveDto) {
    const school = await this.find(id);
    if (school.status !== 'PENDING') throw new ConflictException('This school is not pending');
    const waived = waiveFee ?? school.registrationFeeWaived;
    if (!waived && !school.registrationFeePaidAt) {
      throw new ConflictException('Record the registration fee first, or waive it');
    }
    await this.prisma.platform.school.update({
      where: { id },
      data: {
        status: 'ACTIVE',
        approvedAt: new Date(),
        trialEndsAt: trialEnd(trialEndsAt),
        registrationFeeWaived: waived,
      },
    });

    const admin = await this.prisma.platform.user.findFirstOrThrow({
      where: { memberships: { some: { schoolId: id, roles: { some: { role: { code: 'SCHOOL_ADMIN' } } } } } },
    });
    // Handed to the school's admin by the platform admin.
    return { signInWith: admin.email, temporaryPassword: await this.setPassword(admin.id) };
  }

  async reject(id: string, reason: string) {
    const school = await this.find(id);
    if (school.status !== 'PENDING') throw new ConflictException('This school is not pending');
    await this.prisma.platform.school.update({
      where: { id },
      data: { status: 'REJECTED', rejectionReason: reason },
    });
  }

  async update(id: string, dto: UpdateSchoolDto) {
    const school = await this.find(id);
    if (dto.status && !['ACTIVE', 'SUSPENDED'].includes(school.status)) {
      throw new ConflictException('Approve the school first');
    }
    if (dto.plan) {
      const plan = await this.prisma.platform.plan.findUniqueOrThrow({ where: { code: dto.plan } });
      if (!plan.isAvailable) throw new BadRequestException(`${plan.name} is not available yet`);
    }
    await this.prisma.platform.school.update({ where: { id }, data: dto });
    if (dto.status === 'SUSPENDED') {
      await this.prisma.platform.loginSession.updateMany({
        where: { schoolId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  }

  /** For accounts a school cannot reset itself: its own admin, or one shared between schools. */
  async resetPassword(identifier: string) {
    const id = identifier.trim();
    const lower = id.toLowerCase();
    const user = await this.prisma.platform.user.findFirst({
      where: {
        isPlatformAdmin: false,
        OR: [{ email: lower }, { username: lower }, { phone: { in: [id, normalizePhone(id)] } }],
      },
    });
    if (!user) throw new NotFoundException();
    return { temporaryPassword: await this.setPassword(user.id) };
  }

  private async setPassword(userId: string) {
    const password = temporaryPassword();
    await this.prisma.platform.user.update({
      where: { id: userId },
      data: { passwordHash: await argon2.hash(password) },
    });
    await this.prisma.platform.loginSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return password;
  }

  private async find(id: string) {
    const school = await this.prisma.platform.school.findUnique({ where: { id } });
    if (!school) throw new NotFoundException();
    return school;
  }

  private async createSchool(dto: NewSchoolDto, password: string, extra: object) {
    const passwordHash = await argon2.hash(password);
    return this.prisma.platform.$transaction(async (tx) => {
      const role = await tx.role.findUniqueOrThrow({ where: { code: 'SCHOOL_ADMIN' } });
      const school = await tx.school.create({
        data: {
          code: schoolCode(dto.schoolName),
          name: dto.schoolName.trim(),
          district: dto.district.trim(),
          contactPhone: dto.phone,
          billingPeriod: dto.billingPeriod,
          ...extra,
        },
      });
      const user = await tx.user.create({
        data: {
          fullName: dto.adminName.trim(),
          username: dto.username?.toLowerCase(),
          email: dto.email.toLowerCase(),
          phone: dto.phone,
          passwordHash: await argon2.hash(password),
          mustChangePassword: true,
        },
      });
      const member = await tx.schoolUser.create({ data: { schoolId: school.id, userId: user.id } });
      await tx.userRole.create({
        data: { schoolId: school.id, schoolUserId: member.id, roleId: role.id },
      });
      return school;
    });
  }
}