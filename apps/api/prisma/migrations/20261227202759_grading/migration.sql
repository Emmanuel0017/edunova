-- CreateTable
CREATE TABLE "grading_scales" (
    "school_id" UUID NOT NULL,
    "level" TEXT NOT NULL,
    "minimums" INTEGER[],

    CONSTRAINT "grading_scales_pkey" PRIMARY KEY ("school_id","level")
);

-- Added by hand: check and tenant isolation.
ALTER TABLE grading_scales ADD CONSTRAINT grading_scales_level CHECK (level IN ('JCE','MSCE'));
ALTER TABLE grading_scales ENABLE ROW LEVEL SECURITY;
ALTER TABLE grading_scales FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON grading_scales TO edunova_app
  USING (school_id = app_school_id()) WITH CHECK (school_id = app_school_id());