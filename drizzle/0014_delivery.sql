CREATE TABLE "sale_fees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sale_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name_th" text NOT NULL,
	"name_ja" text NOT NULL,
	"amount" integer NOT NULL,
	"tax_rate_id" uuid NOT NULL,
	"tax_rate_percentage" numeric(5, 2) NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "sale_fees_code_check" CHECK ("sale_fees"."code" in ('shipping', 'cool', 'cod')),
	CONSTRAINT "sale_fees_amount_check" CHECK ("sale_fees"."amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "sale_fees" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sales" DROP CONSTRAINT "sales_payment_method_check";--> statement-breakpoint
ALTER TABLE "sales" DROP CONSTRAINT "sales_cash_check";--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "postal_code" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "address" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "fulfillment" text DEFAULT 'pickup' NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "delivery_name" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "delivery_phone" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "delivery_postal_code" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "delivery_address" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "carrier" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "tracking_number" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "delivery_status" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "shipped_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "delivered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sale_fees" ADD CONSTRAINT "sale_fees_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_fees" ADD CONSTRAINT "sale_fees_tax_rate_id_tax_rates_id_fk" FOREIGN KEY ("tax_rate_id") REFERENCES "public"."tax_rates"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sale_fees_sale_code_idx" ON "sale_fees" USING btree ("sale_id","code");--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_postal_code_check" CHECK ("customers"."postal_code" is null or "customers"."postal_code" ~ '^[0-9]{3}-[0-9]{4}$');--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_address_check" CHECK ("customers"."address" is null or length(trim("customers"."address")) > 0);--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_fulfillment_check" CHECK ("sales"."fulfillment" in ('pickup', 'delivery'));--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_cod_delivery_check" CHECK ("sales"."payment_method" <> 'cod' or "sales"."fulfillment" = 'delivery');--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_carrier_check" CHECK ("sales"."carrier" is null or "sales"."carrier" in ('yamato', 'sagawa', 'japan_post', 'other'));--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_delivery_status_check" CHECK ("sales"."delivery_status" is null or "sales"."delivery_status" in ('preparing', 'shipped', 'delivered'));--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_delivery_fields_check" CHECK (("sales"."fulfillment" = 'pickup' and "sales"."delivery_name" is null and "sales"."delivery_phone" is null and "sales"."delivery_postal_code" is null
            and "sales"."delivery_address" is null and "sales"."carrier" is null and "sales"."tracking_number" is null and "sales"."delivery_status" is null
            and "sales"."shipped_at" is null and "sales"."delivered_at" is null)
        or ("sales"."fulfillment" = 'delivery' and length(trim(coalesce("sales"."delivery_name", ''))) > 0 and length(trim(coalesce("sales"."delivery_phone", ''))) > 0
            and "sales"."delivery_postal_code" ~ '^[0-9]{3}-[0-9]{4}$' and length(trim(coalesce("sales"."delivery_address", ''))) > 0
            and "sales"."carrier" is not null and "sales"."delivery_status" is not null));--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_payment_method_check" CHECK ("sales"."payment_method" in ('cash', 'bank_transfer', 'cod'));--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_cash_check" CHECK (("sales"."payment_method" = 'cash' and "sales"."cash_received" is not null and "sales"."cash_received" >= "sales"."total" and "sales"."change_given" = "sales"."cash_received" - "sales"."total")
        or ("sales"."payment_method" in ('bank_transfer', 'cod') and "sales"."cash_received" is null and "sales"."change_given" is null));--> statement-breakpoint
-- After a sale only two kinds of change are allowed: cancelling it, and for a delivery the
-- shipping details that are not known at the register (carrier, tracking number, status).
CREATE OR REPLACE FUNCTION "public"."protect_sales"() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'sales can not be deleted; cancel the sale instead';
	END IF;
	IF OLD.status = 'cancelled' THEN
		RAISE EXCEPTION 'a cancelled sale can not be changed';
	END IF;
	IF (to_jsonb(NEW) - 'status' - 'cancelled_at' - 'cancelled_by' - 'cancel_reason'
			- 'carrier' - 'tracking_number' - 'delivery_status' - 'shipped_at' - 'delivered_at')
		IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'cancelled_at' - 'cancelled_by' - 'cancel_reason'
			- 'carrier' - 'tracking_number' - 'delivery_status' - 'shipped_at' - 'delivered_at') THEN
		RAISE EXCEPTION 'a sale can only be cancelled or have its shipping details updated, not edited';
	END IF;
	IF OLD.fulfillment = 'pickup' AND (
		NEW.carrier IS DISTINCT FROM OLD.carrier OR NEW.tracking_number IS DISTINCT FROM OLD.tracking_number
		OR NEW.delivery_status IS DISTINCT FROM OLD.delivery_status OR NEW.shipped_at IS DISTINCT FROM OLD.shipped_at
		OR NEW.delivered_at IS DISTINCT FROM OLD.delivered_at) THEN
		RAISE EXCEPTION 'a pickup sale has no shipping details';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "sale_fees_append_only"
BEFORE UPDATE OR DELETE ON "public"."sale_fees"
FOR EACH ROW EXECUTE FUNCTION "public"."prevent_sale_lines_modification"();