/*
  Warnings:

  - A unique constraint covering the columns `[school_id,school_user_id]` on the table `students` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "students" ADD COLUMN     "school_user_id" UUID;

-- CreateTable
CREATE TABLE "student_guardians" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "school_user_id" UUID NOT NULL,
    "relationship" TEXT NOT NULL,

    CONSTRAINT "student_guardians_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "student_guardians_school_id_student_id_school_user_id_key" ON "student_guardians"("school_id", "student_id", "school_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "students_school_id_school_user_id_key" ON "students"("school_id", "school_user_id");

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_school_id_school_user_id_fkey" FOREIGN KEY ("school_id", "school_user_id") REFERENCES "school_users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_guardians" ADD CONSTRAINT "student_guardians_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_guardians" ADD CONSTRAINT "student_guardians_school_id_school_user_id_fkey" FOREIGN KEY ("school_id", "school_user_id") REFERENCES "school_users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Added by hand: tenant isolation, and linking an account in the same transaction that creates it.
ALTER TABLE student_guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_guardians FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON student_guardians TO edunova_app
  USING (school_id = app_school_id()) WITH CHECK (school_id = app_school_id());

GRANT SELECT, INSERT ON student_guardians TO edunova_auth;
CREATE POLICY auth_link ON student_guardians TO edunova_auth
  USING (school_id = app_school_id()) WITH CHECK (school_id = app_school_id());

GRANT SELECT (id, school_id, school_user_id), UPDATE (school_user_id, updated_at) ON students TO edunova_auth;
CREATE POLICY auth_link ON students TO edunova_auth
  USING (school_id = app_school_id()) WITH CHECK (school_id = app_school_id());