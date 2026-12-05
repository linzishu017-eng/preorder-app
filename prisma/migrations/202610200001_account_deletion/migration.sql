ALTER TABLE users ADD COLUMN deletion_requested_at timestamptz(3);
ALTER TABLE users ADD COLUMN deletion_due_at timestamptz(3);
ALTER TABLE users ADD CONSTRAINT deletion_dates CHECK (
 (deletion_requested_at IS NULL AND deletion_due_at IS NULL) OR
 (deletion_requested_at IS NOT NULL AND deletion_due_at = deletion_requested_at + interval '30 days')
);
CREATE INDEX users_deletion_due ON users(deletion_due_at) WHERE deletion_due_at IS NOT NULL;

-- Durable cleanup queue contains random storage keys only, never account details.
CREATE TABLE account_file_cleanup (
 storage_key text PRIMARY KEY,
 created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON account_file_cleanup FROM PUBLIC;

-- History remains immutable for normal runtime roles. Only the bounded purge
-- function's owner may delete history for an account whose grace period ended.
CREATE FUNCTION account_purge_allowed(owner_id uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $$
 SELECT current_user = pg_get_userbyid(p.proowner)
 AND current_setting('app.purge_user_id',true) = owner_id::text
 AND EXISTS (SELECT 1 FROM public.users WHERE id=owner_id AND deletion_due_at<=now())
 FROM pg_proc p WHERE p.proname='purge_expired_account' AND p.pronamespace='public'::regnamespace
$$;

CREATE OR REPLACE FUNCTION guard_payment_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP = 'DELETE' THEN
   IF public.account_purge_allowed(OLD.user_id) THEN RETURN OLD; END IF;
   RAISE EXCEPTION 'Payment history cannot be deleted' USING ERRCODE='23514';
 END IF;
 IF OLD.voided_at IS NOT NULL OR NEW.voided_at IS NULL OR
   (to_jsonb(NEW) - 'voided_at' - 'void_reason') IS DISTINCT FROM (to_jsonb(OLD) - 'voided_at' - 'void_reason')
 THEN RAISE EXCEPTION 'Only an audited void is allowed' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION guard_event_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' AND public.account_purge_allowed(OLD.user_id) THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'Activity history is append-only' USING ERRCODE='23514';
END $$;

CREATE FUNCTION purge_expired_account(target uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 PERFORM 1 FROM public.users WHERE id=target AND deletion_due_at<=now() FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM set_config('app.user_id',target::text,true);
 PERFORM set_config('app.purge_user_id',target::text,true);
 INSERT INTO public.account_file_cleanup(storage_key)
 SELECT storage_key FROM public.attachments WHERE user_id=target ON CONFLICT DO NOTHING;
 UPDATE public.products SET image_attachment_id=NULL WHERE user_id=target;
 UPDATE public.inventory_units SET active_sale_id=NULL,ownership_status='IN_STOCK'
 WHERE user_id=target AND active_sale_id IS NOT NULL;
 DELETE FROM public.activity_events WHERE user_id=target;
 DELETE FROM public.notifications WHERE user_id=target;
 DELETE FROM public.wishlist_items WHERE user_id=target;
 DELETE FROM public.sale_items WHERE user_id=target;
 DELETE FROM public.sales WHERE user_id=target;
 DELETE FROM public.inventory_units WHERE user_id=target;
 DELETE FROM public.shipment_lines WHERE user_id=target;
 DELETE FROM public.shipments WHERE user_id=target;
 DELETE FROM public.attachments WHERE user_id=target;
 DELETE FROM public.payment_entries WHERE user_id=target;
 DELETE FROM public.preorder_lines WHERE user_id=target;
 DELETE FROM public.preorders WHERE user_id=target;
 DELETE FROM public.products WHERE user_id=target;
 DELETE FROM public.sellers WHERE user_id=target;
 DELETE FROM public.user_preferences WHERE user_id=target;
 DELETE FROM public.idempotency_requests WHERE user_id=target;
 DELETE FROM public.password_reset_tokens WHERE user_id=target;
 DELETE FROM public.auth_sessions WHERE user_id=target;
 DELETE FROM public.users WHERE id=target;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION purge_expired_account(uuid) FROM PUBLIC;
