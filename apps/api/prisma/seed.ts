import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import * as argon2 from 'argon2';
import { PrismaClient, RoleCode } from '../src/generated/prisma/client';

const env = (name: string) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set in .env`);
  return value;
};

const password = (name: string) => {
  const value = env(name);
  if (value.length < 12) throw new Error(`${name} must be at least 12 characters`);
  return value;
};

// Provisional permission names: nothing enforces them yet.
const ROLES: Record<RoleCode, { name: string; permissions: string[] }> = {
  SUPER_ADMIN: { name: 'Platform Super Admin', permissions: ['platform:manage'] },
  SCHOOL_ADMIN: {
    name: 'School Admin',
    permissions: ['school:manage', 'users:manage', 'academics:manage', 'results:view', 'academics:view', 'students:view', 'students:manage', 'students:export', 'results:export'],
  },
  HEAD_TEACHER: {
    name: 'Head Teacher',
    permissions: ['results:view', 'results:approve', 'results:publish', 'academics:view', 'students:view', 'students:export', 'results:export'],
  },
  EXAM_OFFICER: {
    name: 'Exam Officer',
    permissions: ['assessments:manage', 'results:view', 'results:process', 'academics:view', 'students:view', 'students:manage', 'students:export', 'results:export'],
  },
  TEACHER: {
    name: 'Teacher',
    permissions: ['marks:enter', 'results:view', 'academics:view', 'students:view', 'students:export', 'results:export'],
  },
  STUDENT: { name: 'Student', permissions: ['results:view-own'] },
  PARENT: { name: 'Parent/Guardian', permissions: ['results:view-child'] },
};

async function main() {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: env('PLATFORM_DATABASE_URL') }),
  });

  // Existing accounts are left untouched, so re-running never resets a password.
  const ensureUser = async (username: string, secret: string, fullName: string, isPlatformAdmin = false) => {
    const existing = await db.user.findUnique({ where: { username } });
    if (existing) return existing;
    return db.user.create({
      data: { username, fullName, isPlatformAdmin, passwordHash: await argon2.hash(secret) },
    });
  };

  try {
    for (const [code, role] of Object.entries(ROLES) as [RoleCode, (typeof ROLES)[RoleCode]][]) {
      await db.role.upsert({ where: { code }, update: role, create: { code, ...role } });
    }

    const school = await db.school.upsert({
      where: { code: env('SEED_SCHOOL_CODE') },
      update: {},
      create: { code: env('SEED_SCHOOL_CODE'), name: env('SEED_SCHOOL_NAME') },
    });

    await ensureUser('superadmin', password('SEED_SUPERADMIN_PASSWORD'), 'Platform Admin', true);
    const admin = await ensureUser('schooladmin', password('SEED_ADMIN_PASSWORD'), 'School Admin');

    const membership = await db.schoolUser.upsert({
      where: { schoolId_userId: { schoolId: school.id, userId: admin.id } },
      update: {},
      create: { schoolId: school.id, userId: admin.id },
    });
    const { id: roleId } = await db.role.findUniqueOrThrow({ where: { code: 'SCHOOL_ADMIN' } });
    await db.userRole.upsert({
      where: {
        schoolId_schoolUserId_roleId: { schoolId: school.id, schoolUserId: membership.id, roleId },
      },
      update: {},
      create: { schoolId: school.id, schoolUserId: membership.id, roleId },
    });

    console.log(`Seeded ${Object.keys(ROLES).length} roles, school "${school.name}", superadmin and schooladmin`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});