-- roles is shared by every school: the tenant role may only read it
REVOKE INSERT, UPDATE, DELETE ON roles FROM edunova_app;

-- Prisma's history table picked up the blanket grant in the first migration.
-- The guard is needed because the shadow database may not have the table.
DO $$
BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    REVOKE ALL ON _prisma_migrations FROM edunova_app, edunova_platform;
  END IF;
END $$;