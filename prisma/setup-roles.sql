-- Run once as database administrator after migrations. Roles contain no login passwords.
-- Grant these roles to separately provisioned LOGIN roles; never grant both to the same runtime.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='preorder_app') THEN CREATE ROLE preorder_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='preorder_auth') THEN CREATE ROLE preorder_auth NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS; END IF;
END $$;
GRANT USAGE ON SCHEMA public TO preorder_app, preorder_auth;
GRANT SELECT(id,email_normalized,display_name,default_currency,time_zone,date_format,created_at,updated_at,version),
 UPDATE(display_name,default_currency,time_zone,date_format,updated_at,version) ON users TO preorder_app;
GRANT SELECT,INSERT,UPDATE ON users,auth_sessions,password_reset_tokens TO preorder_auth;
DROP POLICY IF EXISTS auth_account_access ON users;
CREATE POLICY auth_account_access ON users TO preorder_auth USING (true) WITH CHECK (true);
GRANT SELECT,INSERT,UPDATE ON user_preferences TO preorder_app;
GRANT SELECT,INSERT,UPDATE ON products TO preorder_app;
GRANT SELECT,INSERT,UPDATE ON sellers TO preorder_app;
GRANT SELECT,INSERT,UPDATE ON preorders TO preorder_app;
GRANT SELECT,INSERT,UPDATE ON preorder_lines TO preorder_app;
GRANT SELECT,INSERT,UPDATE ON payment_entries TO preorder_app;
GRANT SELECT,INSERT,UPDATE ON idempotency_requests TO preorder_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON shipments TO preorder_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON shipment_lines TO preorder_app;
GRANT SELECT,INSERT,UPDATE ON inventory_units TO preorder_app;
GRANT SELECT,INSERT,UPDATE ON sales TO preorder_app;
GRANT SELECT,INSERT,UPDATE ON sale_items TO preorder_app;
GRANT SELECT,INSERT,UPDATE ON attachments TO preorder_app;
GRANT SELECT,INSERT,UPDATE ON wishlist_items TO preorder_app;
GRANT SELECT,INSERT,UPDATE ON activity_events TO preorder_app;
GRANT SELECT,INSERT,UPDATE ON notifications TO preorder_app;
-- Removing an unsent shipment also removes its now-invalid reminder rows.
GRANT DELETE ON notifications TO preorder_app;
REVOKE UPDATE ON activity_events FROM preorder_app;
GRANT SELECT(deletion_requested_at,deletion_due_at) ON users TO preorder_app;
GRANT EXECUTE ON FUNCTION purge_expired_account(uuid) TO preorder_auth;
GRANT SELECT,DELETE ON account_file_cleanup TO preorder_auth;
