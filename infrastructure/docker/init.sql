CREATE ROLE edunova_migrator LOGIN PASSWORD 'migrator_pw' CREATEDB;
CREATE ROLE edunova_app      LOGIN PASSWORD 'app_pw'      NOBYPASSRLS;
CREATE ROLE edunova_auth     LOGIN PASSWORD 'auth_pw'     NOBYPASSRLS;
CREATE ROLE edunova_platform LOGIN PASSWORD 'platform_pw' BYPASSRLS;

GRANT CONNECT ON DATABASE edunova TO edunova_app, edunova_auth, edunova_platform;
GRANT CREATE  ON DATABASE edunova TO edunova_migrator;
ALTER SCHEMA public OWNER TO edunova_migrator;
GRANT USAGE ON SCHEMA public TO edunova_app, edunova_auth, edunova_platform;