-- AlterTable
ALTER TABLE "users" ADD COLUMN     "must_change_password" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "data_transfers" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "rows" INTEGER NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "data_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "data_transfers_school_id_created_at_idx" ON "data_transfers"("school_id", "created_at");

-- Added by hand: the auth role may set the reminder flag; the transfer log is tenant-scoped and append-only.
GRANT UPDATE (must_change_password) ON users TO edunova_auth;

ALTER TABLE data_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE data_transfers FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON data_transfers TO edunova_app
  USING (school_id = app_school_id()) WITH CHECK (school_id = app_school_id());
REVOKE UPDATE, DELETE ON data_transfers FROM edunova_app;