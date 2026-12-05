ALTER TABLE preorders ADD COLUMN archived_at timestamptz(3);
ALTER TABLE preorders ADD COLUMN import_key text, ADD COLUMN import_hash text;
ALTER TABLE payment_entries ADD COLUMN import_key text, ADD COLUMN import_hash text;
CREATE UNIQUE INDEX preorder_import_key ON preorders(user_id,import_key) WHERE import_key IS NOT NULL;
CREATE UNIQUE INDEX payment_import_key ON payment_entries(user_id,import_key) WHERE import_key IS NOT NULL;
CREATE INDEX preorder_archive_list ON preorders(user_id,archived_at,created_at,id);
