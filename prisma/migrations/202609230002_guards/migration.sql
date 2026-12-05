-- Additional PostgreSQL constraints unsupported by Prisma's schema DSL.
-- Keep these guards in migrations; do not replace migration deployment with db push.
ALTER TABLE "preorders" ADD CONSTRAINT "preorders_discount_minor_range" CHECK ("discount_minor" BETWEEN 0 AND 99999999999999);
ALTER TABLE "preorders" ADD CONSTRAINT "preorders_purchase_shipping_minor_range" CHECK ("purchase_shipping_minor" BETWEEN 0 AND 99999999999999);
ALTER TABLE "preorders" ADD CONSTRAINT "preorders_other_purchase_fee_minor_range" CHECK ("other_purchase_fee_minor" BETWEEN 0 AND 99999999999999);
ALTER TABLE "preorders" ADD CONSTRAINT "preorders_deposit_required_minor_range" CHECK ("deposit_required_minor" BETWEEN 0 AND 99999999999999);
ALTER TABLE "preorders" ADD CONSTRAINT "preorders_retained_loss_minor_range" CHECK ("retained_loss_minor" BETWEEN 0 AND 99999999999999);
ALTER TABLE "preorder_lines" ADD CONSTRAINT "preorder_lines_unit_price_minor_range" CHECK ("unit_price_minor" BETWEEN 0 AND 99999999999999);
ALTER TABLE "payment_entries" ADD CONSTRAINT "payment_entries_amount_minor_range" CHECK ("amount_minor" BETWEEN 1 AND 99999999999999);
ALTER TABLE "inventory_units" ADD CONSTRAINT "inventory_units_acquisition_cost_minor_range" CHECK ("acquisition_cost_minor" BETWEEN 0 AND 99999999999999);
ALTER TABLE "sales" ADD CONSTRAINT "sales_sale_price_minor_range" CHECK ("sale_price_minor" BETWEEN 0 AND 99999999999999);
ALTER TABLE "sales" ADD CONSTRAINT "sales_selling_fee_minor_range" CHECK ("selling_fee_minor" BETWEEN 0 AND 99999999999999);
ALTER TABLE "sales" ADD CONSTRAINT "sales_shipping_fee_minor_range" CHECK ("shipping_fee_minor" BETWEEN 0 AND 99999999999999);
ALTER TABLE "sales" ADD CONSTRAINT "sales_other_cost_minor_range" CHECK ("other_cost_minor" BETWEEN 0 AND 99999999999999);
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_acquisition_cost_snapshot_minor_range" CHECK ("acquisition_cost_snapshot_minor" BETWEEN 0 AND 99999999999999);
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_expected_price_minor_range" CHECK ("expected_price_minor" BETWEEN 0 AND 99999999999999);

ALTER TABLE users ADD CONSTRAINT user_name_nonempty CHECK (length(btrim(display_name)) > 0);
ALTER TABLE users ADD CONSTRAINT email_normalized CHECK (email_normalized = lower(btrim(email_normalized)));
ALTER TABLE users ADD CONSTRAINT date_format_allowed CHECK (date_format IN ('YYYY-MM-DD','DD/MM/YYYY','MM/DD/YYYY'));
ALTER TABLE user_preferences ADD CONSTRAINT due_soon_range CHECK (due_soon_days BETWEEN 0 AND 30);
ALTER TABLE products ADD CONSTRAINT product_name_nonempty CHECK (length(btrim(name)) > 0);
ALTER TABLE sellers ADD CONSTRAINT seller_name_nonempty CHECK (length(btrim(name)) > 0);
ALTER TABLE preorder_lines ADD CONSTRAINT quantity_range CHECK (quantity BETWEEN 1 AND 1000);
ALTER TABLE shipment_lines ADD CONSTRAINT shipment_quantity_range CHECK (quantity BETWEEN 1 AND 1000);
ALTER TABLE inventory_units ADD CONSTRAINT unit_number_positive CHECK (unit_number BETWEEN 1 AND 1000);
ALTER TABLE inventory_units ADD CONSTRAINT sold_has_active_sale CHECK ((ownership_status = 'SOLD') = (active_sale_id IS NOT NULL));
ALTER TABLE inventory_units ADD CONSTRAINT held_has_receipt CHECK (ownership_status NOT IN ('IN_STOCK','SOLD','TRANSFERRED') OR (received_on IS NOT NULL AND condition IS NOT NULL));
ALTER TABLE inventory_units ADD CONSTRAINT incoming_no_receipt CHECK (ownership_status NOT IN ('INCOMING','CANCELLED') OR received_on IS NULL);
ALTER TABLE payment_entries ADD CONSTRAINT refund_direction_matches CHECK ((direction = 'REFUND') = (payment_type = 'REFUND'));
ALTER TABLE payment_entries ADD CONSTRAINT void_has_reason CHECK ((voided_at IS NULL AND void_reason IS NULL) OR (voided_at IS NOT NULL AND void_reason IS NOT NULL AND length(btrim(void_reason)) > 0));
ALTER TABLE preorders ADD CONSTRAINT cancelled_has_settlement CHECK (
  (lifecycle = 'ACTIVE' AND cancelled_on IS NULL AND cancelled_at IS NULL AND retained_loss_minor IS NULL AND cancellation_reason IS NULL)
  OR (lifecycle = 'CANCELLED' AND cancelled_on IS NOT NULL AND cancelled_at IS NOT NULL AND retained_loss_minor IS NOT NULL AND cancellation_reason IS NOT NULL AND length(btrim(cancellation_reason)) > 0)
);
ALTER TABLE attachments ADD CONSTRAINT exactly_one_parent CHECK (num_nonnulls(product_id,payment_entry_id) = 1);
ALTER TABLE attachments ADD CONSTRAINT attachment_size_and_type CHECK (
 size_bytes > 0 AND ((product_id IS NOT NULL AND size_bytes <= 5242880 AND mime_type IN ('image/jpeg','image/png'))
 OR (payment_entry_id IS NOT NULL AND size_bytes <= 10485760 AND mime_type IN ('image/jpeg','image/png','application/pdf')))
);
ALTER TABLE idempotency_requests ADD CONSTRAINT complete_response_tuple CHECK (
 (response_status IS NULL AND response_body IS NULL AND completed_at IS NULL) OR
 (response_status BETWEEN 200 AND 299 AND response_body IS NOT NULL AND completed_at IS NOT NULL)
);
ALTER TABLE notifications ADD CONSTRAINT notification_has_entity CHECK (num_nonnulls(preorder_id,shipment_id) >= 1);
CREATE UNIQUE INDEX notification_order_dedupe ON notifications(user_id,preorder_id,kind,scheduled_for) WHERE shipment_id IS NULL;
CREATE UNIQUE INDEX notification_shipment_dedupe ON notifications(user_id,shipment_id,kind,scheduled_for) WHERE shipment_id IS NOT NULL;
ALTER TABLE inventory_units ADD CONSTRAINT active_sale_item_exists FOREIGN KEY (user_id,active_sale_id,id)
 REFERENCES sale_items(user_id,sale_id,inventory_unit_id) ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED;

-- Once written, a payment may only be voided once. Financial edits require a replacement row.
CREATE FUNCTION guard_payment_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Payment history cannot be deleted' USING ERRCODE='23514'; END IF;
 IF OLD.voided_at IS NOT NULL OR NEW.voided_at IS NULL OR
   (to_jsonb(NEW) - 'voided_at' - 'void_reason') IS DISTINCT FROM (to_jsonb(OLD) - 'voided_at' - 'void_reason')
 THEN RAISE EXCEPTION 'Only an audited void is allowed' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER payment_history_guard BEFORE UPDATE OR DELETE ON payment_entries FOR EACH ROW EXECUTE FUNCTION guard_payment_history();
CREATE FUNCTION guard_event_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Activity history is append-only' USING ERRCODE='23514'; END $$;
CREATE TRIGGER event_history_guard BEFORE UPDATE OR DELETE ON activity_events FOR EACH ROW EXECUTE FUNCTION guard_event_history();

-- Owner columns are immutable even for a service accidentally issuing an unscoped update.
CREATE FUNCTION guard_owner_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.id IS DISTINCT FROM OLD.id
 THEN RAISE EXCEPTION 'Record identity is immutable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

-- Same-owner foreign keys are necessary but not sufficient: shipment lines must share one order.
CREATE FUNCTION guard_shipment_order() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ship_order uuid; line_order uuid;
BEGIN
 SELECT preorder_id INTO ship_order FROM shipments WHERE user_id=NEW.user_id AND id=NEW.shipment_id;
 SELECT preorder_id INTO line_order FROM preorder_lines WHERE user_id=NEW.user_id AND id=NEW.preorder_line_id;
 IF ship_order IS NULL OR line_order IS NULL OR ship_order <> line_order
 THEN RAISE EXCEPTION 'Invalid shipment assignment' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER shipment_order_guard BEFORE INSERT OR UPDATE ON shipment_lines FOR EACH ROW EXECUTE FUNCTION guard_shipment_order();
CREATE FUNCTION guard_unit_shipment_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.shipment_line_id IS NOT NULL AND NOT EXISTS (
 SELECT 1 FROM shipment_lines WHERE user_id=NEW.user_id AND id=NEW.shipment_line_id AND preorder_line_id=NEW.preorder_line_id)
 THEN RAISE EXCEPTION 'Invalid unit shipment assignment' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER unit_shipment_guard BEFORE INSERT OR UPDATE ON inventory_units FOR EACH ROW EXECUTE FUNCTION guard_unit_shipment_line();
CREATE FUNCTION guard_product_image() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.image_attachment_id IS NOT NULL AND NOT EXISTS (
 SELECT 1 FROM attachments WHERE user_id=NEW.user_id AND id=NEW.image_attachment_id AND product_id=NEW.id AND deleted_at IS NULL)
 THEN RAISE EXCEPTION 'Invalid product image' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER product_image_guard BEFORE INSERT OR UPDATE ON products FOR EACH ROW EXECUTE FUNCTION guard_product_image();
CREATE TRIGGER immutable_identity BEFORE UPDATE ON auth_sessions FOR EACH ROW EXECUTE FUNCTION guard_owner_identity();
CREATE TRIGGER immutable_identity BEFORE UPDATE ON password_reset_tokens FOR EACH ROW EXECUTE FUNCTION guard_owner_identity();
CREATE TRIGGER immutable_identity BEFORE UPDATE ON user_preferences FOR EACH ROW EXECUTE FUNCTION guard_owner_identity();
CREATE TRIGGER immutable_identity BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION guard_owner_identity();
CREATE TRIGGER immutable_identity BEFORE UPDATE ON sellers FOR EACH ROW EXECUTE FUNCTION guard_owner_identity();
CREATE TRIGGER immutable_identity BEFORE UPDATE ON preorders FOR EACH ROW EXECUTE FUNCTION guard_owner_identity();
CREATE TRIGGER immutable_identity BEFORE UPDATE ON preorder_lines FOR EACH ROW EXECUTE FUNCTION guard_owner_identity();
CREATE TRIGGER immutable_identity BEFORE UPDATE ON payment_entries FOR EACH ROW EXECUTE FUNCTION guard_owner_identity();
CREATE TRIGGER immutable_identity BEFORE UPDATE ON idempotency_requests FOR EACH ROW EXECUTE FUNCTION guard_owner_identity();
CREATE TRIGGER immutable_identity BEFORE UPDATE ON shipments FOR EACH ROW EXECUTE FUNCTION guard_owner_identity();
CREATE TRIGGER immutable_identity BEFORE UPDATE ON shipment_lines FOR EACH ROW EXECUTE FUNCTION guard_owner_identity();
CREATE TRIGGER immutable_identity BEFORE UPDATE ON inventory_units FOR EACH ROW EXECUTE FUNCTION guard_owner_identity();
CREATE TRIGGER immutable_identity BEFORE UPDATE ON sales FOR EACH ROW EXECUTE FUNCTION guard_owner_identity();
CREATE TRIGGER immutable_identity BEFORE UPDATE ON sale_items FOR EACH ROW EXECUTE FUNCTION guard_owner_identity();
CREATE TRIGGER immutable_identity BEFORE UPDATE ON attachments FOR EACH ROW EXECUTE FUNCTION guard_owner_identity();
CREATE TRIGGER immutable_identity BEFORE UPDATE ON wishlist_items FOR EACH ROW EXECUTE FUNCTION guard_owner_identity();
CREATE TRIGGER immutable_identity BEFORE UPDATE ON activity_events FOR EACH ROW EXECUTE FUNCTION guard_owner_identity();
CREATE TRIGGER immutable_identity BEFORE UPDATE ON notifications FOR EACH ROW EXECUTE FUNCTION guard_owner_identity();
ALTER TABLE users ADD CONSTRAINT users_version_positive CHECK (version > 0);
ALTER TABLE user_preferences ADD CONSTRAINT user_preferences_version_positive CHECK (version > 0);
ALTER TABLE products ADD CONSTRAINT products_version_positive CHECK (version > 0);
ALTER TABLE sellers ADD CONSTRAINT sellers_version_positive CHECK (version > 0);
ALTER TABLE preorders ADD CONSTRAINT preorders_version_positive CHECK (version > 0);
ALTER TABLE preorder_lines ADD CONSTRAINT preorder_lines_version_positive CHECK (version > 0);
ALTER TABLE shipments ADD CONSTRAINT shipments_version_positive CHECK (version > 0);
ALTER TABLE inventory_units ADD CONSTRAINT inventory_units_version_positive CHECK (version > 0);
ALTER TABLE sales ADD CONSTRAINT sales_version_positive CHECK (version > 0);
ALTER TABLE wishlist_items ADD CONSTRAINT wishlist_items_version_positive CHECK (version > 0);
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON users USING (id = nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (id = nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_preferences FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON user_preferences USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE products FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON products USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE sellers ENABLE ROW LEVEL SECURITY;
ALTER TABLE sellers FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON sellers USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE preorders ENABLE ROW LEVEL SECURITY;
ALTER TABLE preorders FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON preorders USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE preorder_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE preorder_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON preorder_lines USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE payment_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON payment_entries USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE idempotency_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON idempotency_requests USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE shipments FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON shipments USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE shipment_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE shipment_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON shipment_lines USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE inventory_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_units FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON inventory_units USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON sales USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE sale_items FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON sale_items USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE attachments FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON attachments USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE wishlist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE wishlist_items FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON wishlist_items USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE activity_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_events FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON activity_events USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON notifications USING (user_id = nullif(current_setting('app.user_id',true),'')::uuid)
 WITH CHECK (user_id = nullif(current_setting('app.user_id',true),'')::uuid);
