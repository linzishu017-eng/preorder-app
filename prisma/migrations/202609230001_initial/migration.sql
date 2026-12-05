-- CreateEnum
CREATE TYPE "Currency" AS ENUM ('MYR', 'USD', 'CNY', 'SGD', 'GBP', 'EUR');

-- CreateEnum
CREATE TYPE "OrderLifecycle" AS ENUM ('ACTIVE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "GoodsStatus" AS ENUM ('PREORDERED', 'WAITING_PRODUCTION', 'WAITING_MERCHANT_ARRIVAL', 'MERCHANT_RECEIVED', 'WAITING_SHIPMENT', 'SHIPPED', 'IN_TRANSIT', 'DELIVERED');

-- CreateEnum
CREATE TYPE "PaymentDirection" AS ENUM ('PAYMENT', 'REFUND');

-- CreateEnum
CREATE TYPE "PaymentType" AS ENUM ('DEPOSIT', 'ADDITIONAL', 'FINAL', 'REFUND');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('BANK_TRANSFER', 'CREDIT_CARD', 'CASH', 'DUITNOW', 'TOUCH_N_GO', 'PAYPAL', 'OTHER');

-- CreateEnum
CREATE TYPE "ShipmentStatus" AS ENUM ('NOT_SHIPPED', 'PREPARING', 'SHIPPED', 'IN_TRANSIT', 'DELIVERED');

-- CreateEnum
CREATE TYPE "OwnershipStatus" AS ENUM ('INCOMING', 'IN_STOCK', 'SOLD', 'TRANSFERRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ItemCondition" AS ENUM ('NEW', 'OPENED', 'DAMAGED', 'USED', 'OTHER');

-- CreateEnum
CREATE TYPE "Priority" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "NotificationKind" AS ENUM ('PAYMENT_DUE_SOON', 'PAYMENT_DUE_TODAY', 'PAYMENT_OVERDUE', 'MERCHANT_ARRIVAL_SOON', 'SHIPMENT_DELIVERY_SOON');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email_normalized" VARCHAR(254) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "display_name" VARCHAR(100) NOT NULL,
    "default_currency" "Currency" NOT NULL DEFAULT 'MYR',
    "time_zone" VARCHAR(100) NOT NULL DEFAULT 'Asia/Kuala_Lumpur',
    "date_format" VARCHAR(20) NOT NULL DEFAULT 'YYYY-MM-DD',
    "email_verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "refresh_token_hash" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "last_used_at" TIMESTAMPTZ(3),
    "replaced_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_reset_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_preferences" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "in_app_reminders" BOOLEAN NOT NULL DEFAULT true,
    "due_soon_days" INTEGER NOT NULL DEFAULT 3,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "user_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "brand" VARCHAR(200),
    "category" VARCHAR(200),
    "variant" VARCHAR(200),
    "sku" VARCHAR(200),
    "description" VARCHAR(4000),
    "notes" VARCHAR(4000),
    "image_attachment_id" UUID,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sellers" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "platform" VARCHAR(200),
    "contact" VARCHAR(200),
    "website" VARCHAR(2048),
    "notes" VARCHAR(4000),
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sellers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "preorders" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "seller_id" UUID NOT NULL,
    "order_number" VARCHAR(200),
    "currency" "Currency" NOT NULL,
    "order_date" DATE NOT NULL,
    "expected_merchant_arrival" DATE,
    "merchant_received_on" DATE,
    "final_payment_due_date" DATE,
    "discount_minor" BIGINT NOT NULL DEFAULT 0,
    "purchase_shipping_minor" BIGINT NOT NULL DEFAULT 0,
    "other_purchase_fee_minor" BIGINT NOT NULL DEFAULT 0,
    "deposit_required_minor" BIGINT,
    "lifecycle" "OrderLifecycle" NOT NULL DEFAULT 'ACTIVE',
    "goods_status" "GoodsStatus" NOT NULL DEFAULT 'PREORDERED',
    "cancelled_on" DATE,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancellation_reason" VARCHAR(500),
    "retained_loss_minor" BIGINT,
    "notes" VARCHAR(4000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "preorders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "preorder_lines" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "preorder_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "product_name_snapshot" VARCHAR(200) NOT NULL,
    "variant_snapshot" VARCHAR(200),
    "quantity" INTEGER NOT NULL,
    "unit_price_minor" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "preorder_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_entries" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "preorder_id" UUID NOT NULL,
    "direction" "PaymentDirection" NOT NULL,
    "payment_type" "PaymentType" NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "paid_on" DATE NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" VARCHAR(200),
    "notes" VARCHAR(4000),
    "voided_at" TIMESTAMPTZ(3),
    "void_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_requests" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "operation" VARCHAR(240) NOT NULL,
    "key" UUID NOT NULL,
    "request_hash" VARCHAR(128) NOT NULL,
    "response_status" INTEGER,
    "response_body" JSONB,
    "completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idempotency_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipments" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "preorder_id" UUID NOT NULL,
    "courier" VARCHAR(200),
    "tracking_number" VARCHAR(200),
    "status" "ShipmentStatus" NOT NULL DEFAULT 'PREPARING',
    "shipped_on" DATE,
    "expected_delivery_on" DATE,
    "actual_delivery_on" DATE,
    "notes" VARCHAR(4000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "shipments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipment_lines" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "preorder_line_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shipment_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_units" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "preorder_line_id" UUID NOT NULL,
    "unit_number" INTEGER NOT NULL,
    "shipment_line_id" UUID,
    "active_sale_id" UUID,
    "received_on" DATE,
    "condition" "ItemCondition",
    "ownership_status" "OwnershipStatus" NOT NULL DEFAULT 'INCOMING',
    "acquisition_cost_minor" BIGINT NOT NULL,
    "notes" VARCHAR(4000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "inventory_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "currency" "Currency" NOT NULL,
    "sale_date" DATE NOT NULL,
    "platform" VARCHAR(200),
    "buyer" VARCHAR(200),
    "sale_price_minor" BIGINT NOT NULL,
    "selling_fee_minor" BIGINT NOT NULL DEFAULT 0,
    "shipping_fee_minor" BIGINT NOT NULL DEFAULT 0,
    "other_cost_minor" BIGINT NOT NULL DEFAULT 0,
    "notes" VARCHAR(4000),
    "voided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_items" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "inventory_unit_id" UUID NOT NULL,
    "acquisition_cost_snapshot_minor" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attachments" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "storage_key" VARCHAR(1024) NOT NULL,
    "original_filename" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "product_id" UUID,
    "payment_entry_id" UUID,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wishlist_items" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "brand" VARCHAR(200),
    "expected_price_minor" BIGINT,
    "currency" "Currency" NOT NULL,
    "expected_release_on" DATE,
    "seller_id" UUID,
    "priority" "Priority" NOT NULL DEFAULT 'MEDIUM',
    "notes" VARCHAR(4000),
    "converted_preorder_id" UUID,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "wishlist_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_events" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "preorder_id" UUID,
    "inventory_unit_id" UUID,
    "sale_id" UUID,
    "event_type" VARCHAR(80) NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "safe_details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "preorder_id" UUID,
    "shipment_id" UUID,
    "kind" "NotificationKind" NOT NULL,
    "scheduled_for" DATE NOT NULL,
    "read_at" TIMESTAMPTZ(3),
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_normalized_key" ON "users"("email_normalized");

-- CreateIndex
CREATE UNIQUE INDEX "auth_sessions_refresh_token_hash_key" ON "auth_sessions"("refresh_token_hash");

-- CreateIndex
CREATE INDEX "auth_sessions_user_id_family_id_idx" ON "auth_sessions"("user_id", "family_id");

-- CreateIndex
CREATE INDEX "auth_sessions_expires_at_idx" ON "auth_sessions"("expires_at");

-- CreateIndex
CREATE INDEX "auth_sessions_user_id_created_at_id_idx" ON "auth_sessions"("user_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "auth_sessions_user_id_replaced_by_id_idx" ON "auth_sessions"("user_id", "replaced_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "auth_sessions_user_id_id_key" ON "auth_sessions"("user_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_tokens_token_hash_key" ON "password_reset_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "password_reset_tokens_expires_at_idx" ON "password_reset_tokens"("expires_at");

-- CreateIndex
CREATE INDEX "password_reset_tokens_user_id_created_at_id_idx" ON "password_reset_tokens"("user_id", "created_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_tokens_user_id_id_key" ON "password_reset_tokens"("user_id", "id");

-- CreateIndex
CREATE INDEX "user_preferences_user_id_created_at_id_idx" ON "user_preferences"("user_id", "created_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "user_preferences_user_id_key" ON "user_preferences"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_preferences_user_id_id_key" ON "user_preferences"("user_id", "id");

-- CreateIndex
CREATE INDEX "products_user_id_category_idx" ON "products"("user_id", "category");

-- CreateIndex
CREATE INDEX "products_user_id_created_at_id_idx" ON "products"("user_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "products_user_id_image_attachment_id_idx" ON "products"("user_id", "image_attachment_id");

-- CreateIndex
CREATE UNIQUE INDEX "products_user_id_id_key" ON "products"("user_id", "id");

-- CreateIndex
CREATE INDEX "sellers_user_id_created_at_id_idx" ON "sellers"("user_id", "created_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sellers_user_id_id_key" ON "sellers"("user_id", "id");

-- CreateIndex
CREATE INDEX "preorders_user_id_lifecycle_final_payment_due_date_idx" ON "preorders"("user_id", "lifecycle", "final_payment_due_date");

-- CreateIndex
CREATE INDEX "preorders_user_id_created_at_id_idx" ON "preorders"("user_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "preorders_user_id_seller_id_idx" ON "preorders"("user_id", "seller_id");

-- CreateIndex
CREATE UNIQUE INDEX "preorders_user_id_id_key" ON "preorders"("user_id", "id");

-- CreateIndex
CREATE INDEX "preorder_lines_user_id_created_at_id_idx" ON "preorder_lines"("user_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "preorder_lines_user_id_preorder_id_idx" ON "preorder_lines"("user_id", "preorder_id");

-- CreateIndex
CREATE INDEX "preorder_lines_user_id_product_id_idx" ON "preorder_lines"("user_id", "product_id");

-- CreateIndex
CREATE UNIQUE INDEX "preorder_lines_user_id_id_key" ON "preorder_lines"("user_id", "id");

-- CreateIndex
CREATE INDEX "payment_entries_user_id_preorder_id_paid_on_idx" ON "payment_entries"("user_id", "preorder_id", "paid_on");

-- CreateIndex
CREATE INDEX "payment_entries_user_id_created_at_id_idx" ON "payment_entries"("user_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "payment_entries_user_id_preorder_id_idx" ON "payment_entries"("user_id", "preorder_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_entries_user_id_id_key" ON "payment_entries"("user_id", "id");

-- CreateIndex
CREATE INDEX "idempotency_requests_user_id_created_at_id_idx" ON "idempotency_requests"("user_id", "created_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_requests_user_id_operation_key_key" ON "idempotency_requests"("user_id", "operation", "key");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_requests_user_id_id_key" ON "idempotency_requests"("user_id", "id");

-- CreateIndex
CREATE INDEX "shipments_user_id_created_at_id_idx" ON "shipments"("user_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "shipments_user_id_preorder_id_idx" ON "shipments"("user_id", "preorder_id");

-- CreateIndex
CREATE UNIQUE INDEX "shipments_user_id_id_key" ON "shipments"("user_id", "id");

-- CreateIndex
CREATE INDEX "shipment_lines_user_id_created_at_id_idx" ON "shipment_lines"("user_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "shipment_lines_user_id_shipment_id_idx" ON "shipment_lines"("user_id", "shipment_id");

-- CreateIndex
CREATE INDEX "shipment_lines_user_id_preorder_line_id_idx" ON "shipment_lines"("user_id", "preorder_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "shipment_lines_user_id_shipment_id_preorder_line_id_key" ON "shipment_lines"("user_id", "shipment_id", "preorder_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "shipment_lines_user_id_id_key" ON "shipment_lines"("user_id", "id");

-- CreateIndex
CREATE INDEX "inventory_units_user_id_ownership_status_received_on_idx" ON "inventory_units"("user_id", "ownership_status", "received_on");

-- CreateIndex
CREATE INDEX "inventory_units_user_id_created_at_id_idx" ON "inventory_units"("user_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "inventory_units_user_id_preorder_line_id_idx" ON "inventory_units"("user_id", "preorder_line_id");

-- CreateIndex
CREATE INDEX "inventory_units_user_id_shipment_line_id_idx" ON "inventory_units"("user_id", "shipment_line_id");

-- CreateIndex
CREATE INDEX "inventory_units_user_id_active_sale_id_idx" ON "inventory_units"("user_id", "active_sale_id");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_units_user_id_preorder_line_id_unit_number_key" ON "inventory_units"("user_id", "preorder_line_id", "unit_number");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_units_user_id_id_key" ON "inventory_units"("user_id", "id");

-- CreateIndex
CREATE INDEX "sales_user_id_sale_date_idx" ON "sales"("user_id", "sale_date");

-- CreateIndex
CREATE INDEX "sales_user_id_created_at_id_idx" ON "sales"("user_id", "created_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_user_id_id_key" ON "sales"("user_id", "id");

-- CreateIndex
CREATE INDEX "sale_items_user_id_created_at_id_idx" ON "sale_items"("user_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "sale_items_user_id_sale_id_idx" ON "sale_items"("user_id", "sale_id");

-- CreateIndex
CREATE INDEX "sale_items_user_id_inventory_unit_id_idx" ON "sale_items"("user_id", "inventory_unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_items_user_id_sale_id_inventory_unit_id_key" ON "sale_items"("user_id", "sale_id", "inventory_unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_items_user_id_id_key" ON "sale_items"("user_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "attachments_storage_key_key" ON "attachments"("storage_key");

-- CreateIndex
CREATE INDEX "attachments_user_id_created_at_id_idx" ON "attachments"("user_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "attachments_user_id_product_id_idx" ON "attachments"("user_id", "product_id");

-- CreateIndex
CREATE INDEX "attachments_user_id_payment_entry_id_idx" ON "attachments"("user_id", "payment_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "attachments_user_id_id_key" ON "attachments"("user_id", "id");

-- CreateIndex
CREATE INDEX "wishlist_items_user_id_created_at_id_idx" ON "wishlist_items"("user_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "wishlist_items_user_id_seller_id_idx" ON "wishlist_items"("user_id", "seller_id");

-- CreateIndex
CREATE INDEX "wishlist_items_user_id_converted_preorder_id_idx" ON "wishlist_items"("user_id", "converted_preorder_id");

-- CreateIndex
CREATE UNIQUE INDEX "wishlist_items_user_id_id_key" ON "wishlist_items"("user_id", "id");

-- CreateIndex
CREATE INDEX "activity_events_user_id_created_at_id_idx" ON "activity_events"("user_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "activity_events_user_id_preorder_id_idx" ON "activity_events"("user_id", "preorder_id");

-- CreateIndex
CREATE INDEX "activity_events_user_id_inventory_unit_id_idx" ON "activity_events"("user_id", "inventory_unit_id");

-- CreateIndex
CREATE INDEX "activity_events_user_id_sale_id_idx" ON "activity_events"("user_id", "sale_id");

-- CreateIndex
CREATE UNIQUE INDEX "activity_events_user_id_id_key" ON "activity_events"("user_id", "id");

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_id_idx" ON "notifications"("user_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "notifications_user_id_preorder_id_idx" ON "notifications"("user_id", "preorder_id");

-- CreateIndex
CREATE INDEX "notifications_user_id_shipment_id_idx" ON "notifications"("user_id", "shipment_id");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_user_id_id_key" ON "notifications"("user_id", "id");

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_replaced_by_id_fkey" FOREIGN KEY ("user_id", "replaced_by_id") REFERENCES "auth_sessions"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_user_id_image_attachment_id_fkey" FOREIGN KEY ("user_id", "image_attachment_id") REFERENCES "attachments"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sellers" ADD CONSTRAINT "sellers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "preorders" ADD CONSTRAINT "preorders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "preorders" ADD CONSTRAINT "preorders_user_id_seller_id_fkey" FOREIGN KEY ("user_id", "seller_id") REFERENCES "sellers"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "preorder_lines" ADD CONSTRAINT "preorder_lines_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "preorder_lines" ADD CONSTRAINT "preorder_lines_user_id_preorder_id_fkey" FOREIGN KEY ("user_id", "preorder_id") REFERENCES "preorders"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "preorder_lines" ADD CONSTRAINT "preorder_lines_user_id_product_id_fkey" FOREIGN KEY ("user_id", "product_id") REFERENCES "products"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payment_entries" ADD CONSTRAINT "payment_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payment_entries" ADD CONSTRAINT "payment_entries_user_id_preorder_id_fkey" FOREIGN KEY ("user_id", "preorder_id") REFERENCES "preorders"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "idempotency_requests" ADD CONSTRAINT "idempotency_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_user_id_preorder_id_fkey" FOREIGN KEY ("user_id", "preorder_id") REFERENCES "preorders"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "shipment_lines" ADD CONSTRAINT "shipment_lines_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "shipment_lines" ADD CONSTRAINT "shipment_lines_user_id_shipment_id_fkey" FOREIGN KEY ("user_id", "shipment_id") REFERENCES "shipments"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "shipment_lines" ADD CONSTRAINT "shipment_lines_user_id_preorder_line_id_fkey" FOREIGN KEY ("user_id", "preorder_line_id") REFERENCES "preorder_lines"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "inventory_units" ADD CONSTRAINT "inventory_units_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "inventory_units" ADD CONSTRAINT "inventory_units_user_id_preorder_line_id_fkey" FOREIGN KEY ("user_id", "preorder_line_id") REFERENCES "preorder_lines"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "inventory_units" ADD CONSTRAINT "inventory_units_user_id_shipment_line_id_fkey" FOREIGN KEY ("user_id", "shipment_line_id") REFERENCES "shipment_lines"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "inventory_units" ADD CONSTRAINT "inventory_units_user_id_active_sale_id_fkey" FOREIGN KEY ("user_id", "active_sale_id") REFERENCES "sales"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_user_id_sale_id_fkey" FOREIGN KEY ("user_id", "sale_id") REFERENCES "sales"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_user_id_inventory_unit_id_fkey" FOREIGN KEY ("user_id", "inventory_unit_id") REFERENCES "inventory_units"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_user_id_product_id_fkey" FOREIGN KEY ("user_id", "product_id") REFERENCES "products"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_user_id_payment_entry_id_fkey" FOREIGN KEY ("user_id", "payment_entry_id") REFERENCES "payment_entries"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_user_id_seller_id_fkey" FOREIGN KEY ("user_id", "seller_id") REFERENCES "sellers"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_user_id_converted_preorder_id_fkey" FOREIGN KEY ("user_id", "converted_preorder_id") REFERENCES "preorders"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_user_id_preorder_id_fkey" FOREIGN KEY ("user_id", "preorder_id") REFERENCES "preorders"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_user_id_inventory_unit_id_fkey" FOREIGN KEY ("user_id", "inventory_unit_id") REFERENCES "inventory_units"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_user_id_sale_id_fkey" FOREIGN KEY ("user_id", "sale_id") REFERENCES "sales"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_preorder_id_fkey" FOREIGN KEY ("user_id", "preorder_id") REFERENCES "preorders"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_shipment_id_fkey" FOREIGN KEY ("user_id", "shipment_id") REFERENCES "shipments"("user_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
