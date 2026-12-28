-- CreateEnum
CREATE TYPE "PlanCode" AS ENUM ('TRIAL', 'STANDARD', 'PREMIUM');

-- CreateEnum
CREATE TYPE "BillingPeriod" AS ENUM ('TERM', 'YEAR');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "SchoolStatus" ADD VALUE 'PENDING';
ALTER TYPE "SchoolStatus" ADD VALUE 'REJECTED';

-- AlterTable
ALTER TABLE "schools" ADD COLUMN     "approved_at" TIMESTAMPTZ,
ADD COLUMN     "billing_period" "BillingPeriod" NOT NULL DEFAULT 'TERM',
ADD COLUMN     "contact_phone" TEXT,
ADD COLUMN     "district" TEXT,
ADD COLUMN     "plan" "PlanCode" NOT NULL DEFAULT 'TRIAL',
ADD COLUMN     "registration_fee_paid_at" TIMESTAMPTZ,
ADD COLUMN     "registration_fee_ref" TEXT,
ADD COLUMN     "registration_fee_waived" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "rejection_reason" TEXT,
ADD COLUMN     "trial_ends_at" TIMESTAMPTZ;

-- CreateTable
CREATE TABLE "plans" (
    "code" "PlanCode" NOT NULL,
    "name" TEXT NOT NULL,
    "price_per_student_term" INTEGER NOT NULL,
    "registration_fee" INTEGER NOT NULL DEFAULT 0,
    "is_available" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("code")
);

-- Added by hand: the price list. Schools may read it but never change it.
REVOKE INSERT, UPDATE, DELETE ON plans FROM edunova_app;
INSERT INTO plans (code, name, price_per_student_term, registration_fee, is_available) VALUES
  ('TRIAL',    'Trial (one term)', 0,    20000, true),
  ('STANDARD', 'Standard',         700,  0,     true),
  ('PREMIUM',  'Premium',          2000, 0,     false);