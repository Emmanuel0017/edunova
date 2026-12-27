/*
  Warnings:

  - A unique constraint covering the columns `[school_id,id]` on the table `terms` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "AssessmentType" AS ENUM ('CA', 'EXAM');

-- AlterTable
ALTER TABLE "terms" ADD COLUMN     "ca_weight" INTEGER NOT NULL DEFAULT 40;

-- CreateTable
CREATE TABLE "school_settings" (
    "school_id" UUID NOT NULL,
    "subject_choice_from_form" INTEGER NOT NULL DEFAULT 3,

    CONSTRAINT "school_settings_pkey" PRIMARY KEY ("school_id")
);

-- CreateTable
CREATE TABLE "subject_registrations" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,

    CONSTRAINT "subject_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessments" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "term_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "type" "AssessmentType" NOT NULL,
    "number" INTEGER NOT NULL,
    "max_score" INTEGER NOT NULL,

    CONSTRAINT "assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marks" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "assessment_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "score" DECIMAL(5,2),
    "absent" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_by_id" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "marks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subject_registrations_unique" ON "subject_registrations"("school_id", "academic_year_id", "student_id", "subject_id");

-- CreateIndex
CREATE UNIQUE INDEX "assessments_school_id_id_key" ON "assessments"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "assessments_unique" ON "assessments"("school_id", "term_id", "class_id", "subject_id", "type", "number");

-- CreateIndex
CREATE UNIQUE INDEX "marks_school_id_assessment_id_student_id_key" ON "marks"("school_id", "assessment_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "terms_school_id_id_key" ON "terms"("school_id", "id");

-- AddForeignKey
ALTER TABLE "school_settings" ADD CONSTRAINT "school_settings_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subject_registrations" ADD CONSTRAINT "subject_registrations_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subject_registrations" ADD CONSTRAINT "subject_registrations_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subject_registrations" ADD CONSTRAINT "subject_registrations_school_id_academic_year_id_fkey" FOREIGN KEY ("school_id", "academic_year_id") REFERENCES "academic_years"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subject_registrations" ADD CONSTRAINT "subject_registrations_school_id_subject_id_fkey" FOREIGN KEY ("school_id", "subject_id") REFERENCES "subjects"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_school_id_term_id_fkey" FOREIGN KEY ("school_id", "term_id") REFERENCES "terms"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_school_id_class_id_fkey" FOREIGN KEY ("school_id", "class_id") REFERENCES "classes"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_school_id_subject_id_fkey" FOREIGN KEY ("school_id", "subject_id") REFERENCES "subjects"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marks" ADD CONSTRAINT "marks_school_id_assessment_id_fkey" FOREIGN KEY ("school_id", "assessment_id") REFERENCES "assessments"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marks" ADD CONSTRAINT "marks_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Added by hand: checks and tenant isolation.
ALTER TABLE terms ADD CONSTRAINT terms_ca_weight CHECK (ca_weight BETWEEN 0 AND 100);
ALTER TABLE school_settings ADD CONSTRAINT school_settings_form CHECK (subject_choice_from_form BETWEEN 1 AND 5);
ALTER TABLE assessments ADD CONSTRAINT assessments_number
  CHECK ((type = 'CA' AND number BETWEEN 1 AND 3) OR (type = 'EXAM' AND number = 1));
ALTER TABLE assessments ADD CONSTRAINT assessments_max CHECK (max_score BETWEEN 1 AND 100);
-- A mark is either a score or an absence, never both or neither.
ALTER TABLE marks ADD CONSTRAINT marks_value CHECK (absent = (score IS NULL) AND (score IS NULL OR score >= 0));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['school_settings','subject_registrations','assessments','marks'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I TO edunova_app
                    USING (school_id = app_school_id()) WITH CHECK (school_id = app_school_id())', t);
  END LOOP;
END $$;