-- CreateEnum
CREATE TYPE "SheetStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED');

-- CreateTable
CREATE TABLE "result_sheets" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "term_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "status" "SheetStatus" NOT NULL DEFAULT 'DRAFT',

    CONSTRAINT "result_sheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "publications" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "term_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "results" JSONB NOT NULL,
    "published_by_id" UUID NOT NULL,
    "published_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "publications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "result_events" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "term_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "subject_id" UUID,
    "action" TEXT NOT NULL,
    "note" TEXT,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "result_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mark_history" (
    "id" BIGSERIAL NOT NULL,
    "school_id" UUID NOT NULL,
    "assessment_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "old_score" DECIMAL(5,2),
    "new_score" DECIMAL(5,2),
    "old_absent" BOOLEAN,
    "new_absent" BOOLEAN,
    "user_id" UUID,
    "changed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mark_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "result_sheets_unique" ON "result_sheets"("school_id", "term_id", "class_id", "subject_id");

-- CreateIndex
CREATE UNIQUE INDEX "publications_school_id_term_id_class_id_key" ON "publications"("school_id", "term_id", "class_id");

-- CreateIndex
CREATE INDEX "result_events_school_id_term_id_class_id_idx" ON "result_events"("school_id", "term_id", "class_id");

-- CreateIndex
CREATE INDEX "mark_history_school_id_assessment_id_idx" ON "mark_history"("school_id", "assessment_id");

-- Added by hand: history trigger, tenant isolation, append-only logs.
CREATE OR REPLACE FUNCTION log_mark_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO mark_history (school_id, assessment_id, student_id, old_score, new_score, old_absent, new_absent, user_id)
  VALUES (
    COALESCE(NEW.school_id, OLD.school_id),
    COALESCE(NEW.assessment_id, OLD.assessment_id),
    COALESCE(NEW.student_id, OLD.student_id),
    OLD.score, NEW.score, OLD.absent, NEW.absent,
    NULLIF(current_setting('app.user_id', true), '')::uuid
  );
  RETURN NULL;
END $$;

CREATE TRIGGER marks_history AFTER INSERT OR UPDATE OR DELETE ON marks
  FOR EACH ROW EXECUTE FUNCTION log_mark_change();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['result_sheets','publications','result_events','mark_history'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I TO edunova_app
                    USING (school_id = app_school_id()) WITH CHECK (school_id = app_school_id())', t);
  END LOOP;
END $$;

-- The app can add to the logs but never rewrite them.
REVOKE UPDATE, DELETE ON result_events, mark_history FROM edunova_app;
GRANT USAGE, SELECT ON SEQUENCE mark_history_id_seq TO edunova_app, edunova_platform;