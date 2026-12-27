-- The sign-in role now also manages accounts, but can never create or grant a platform admin.
REVOKE UPDATE ON users FROM edunova_auth;
GRANT UPDATE (password_hash, last_login_at, updated_at) ON users TO edunova_auth;

GRANT INSERT ON users, school_users, user_roles TO edunova_auth;
CREATE POLICY auth_insert ON users FOR INSERT TO edunova_auth
  WITH CHECK (NOT is_platform_admin);
-- Even this role can only add members to the school named in the transaction.
CREATE POLICY auth_insert ON school_users FOR INSERT TO edunova_auth
  WITH CHECK (school_id = app_school_id());
CREATE POLICY auth_insert ON user_roles FOR INSERT TO edunova_auth
  WITH CHECK (school_id = app_school_id());