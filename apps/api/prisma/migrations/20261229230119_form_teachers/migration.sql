-- CreateTable
CREATE TABLE "form_teachers" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "school_user_id" UUID NOT NULL,

    CONSTRAINT "form_teachers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "form_teachers_school_id_academic_year_id_class_id_key" ON "form_teachers"("school_id", "academic_year_id", "class_id");

-- AddForeignKey
ALTER TABLE "form_teachers" ADD CONSTRAINT "form_teachers_school_id_academic_year_id_fkey" FOREIGN KEY ("school_id", "academic_year_id") REFERENCES "academic_years"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_teachers" ADD CONSTRAINT "form_teachers_school_id_class_id_fkey" FOREIGN KEY ("school_id", "class_id") REFERENCES "classes"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_teachers" ADD CONSTRAINT "form_teachers_school_id_school_user_id_fkey" FOREIGN KEY ("school_id", "school_user_id") REFERENCES "school_users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE form_teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE form_teachers FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON form_teachers TO edunova_app
  USING (school_id = app_school_id()) WITH CHECK (school_id = app_school_id());