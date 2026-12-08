CREATE TABLE "receipt_counters" (
	"year" integer PRIMARY KEY NOT NULL,
	"last_number" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "receipt_counters" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sale_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sale_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"sku" text NOT NULL,
	"name_th" text NOT NULL,
	"name_ja" text NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price" integer NOT NULL,
	"price_source" text NOT NULL,
	"line_total" integer NOT NULL,
	"tax_rate_id" uuid NOT NULL,
	"tax_rate_percentage" numeric(5, 2) NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "sale_items_quantity_check" CHECK ("sale_items"."quantity" between 1 and 9999),
	CONSTRAINT "sale_items_price_check" CHECK ("sale_items"."unit_price" > 0),
	CONSTRAINT "sale_items_source_check" CHECK ("sale_items"."price_source" in ('standard', 'group')),
	CONSTRAINT "sale_items_total_check" CHECK ("sale_items"."line_total" = "sale_items"."unit_price" * "sale_items"."quantity")
);
--> statement-breakpoint
ALTER TABLE "sale_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sale_tax_lines" (
	"sale_id" uuid NOT NULL,
	"tax_rate_id" uuid NOT NULL,
	"tax_rate_percentage" numeric(5, 2) NOT NULL,
	"taxable_incl" integer NOT NULL,
	"tax_amount" integer NOT NULL,
	CONSTRAINT "sale_tax_lines_sale_id_tax_rate_id_pk" PRIMARY KEY("sale_id","tax_rate_id"),
	CONSTRAINT "sale_tax_lines_amount_check" CHECK ("sale_tax_lines"."taxable_incl" >= 0 and "sale_tax_lines"."tax_amount" >= 0 and "sale_tax_lines"."tax_amount" <= "sale_tax_lines"."taxable_incl")
);
--> statement-breakpoint
ALTER TABLE "sale_tax_lines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"receipt_number" text NOT NULL,
	"status" text DEFAULT 'completed' NOT NULL,
	"customer_id" uuid,
	"customer_name" text,
	"customer_group_name" text,
	"subtotal" integer NOT NULL,
	"discount_type" text DEFAULT 'none' NOT NULL,
	"discount_value" integer DEFAULT 0 NOT NULL,
	"discount_amount" integer DEFAULT 0 NOT NULL,
	"total" integer NOT NULL,
	"payment_method" text NOT NULL,
	"cash_received" integer,
	"change_given" integer,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason" text,
	CONSTRAINT "sales_receipt_number_unique" UNIQUE("receipt_number"),
	CONSTRAINT "sales_status_check" CHECK ("sales"."status" in ('completed', 'cancelled')),
	CONSTRAINT "sales_payment_method_check" CHECK ("sales"."payment_method" in ('cash', 'bank_transfer')),
	CONSTRAINT "sales_discount_type_check" CHECK ("sales"."discount_type" in ('none', 'amount', 'percent')),
	CONSTRAINT "sales_discount_consistent_check" CHECK (("sales"."discount_type" = 'none' and "sales"."discount_value" = 0 and "sales"."discount_amount" = 0)
        or ("sales"."discount_type" = 'amount' and "sales"."discount_value" > 0 and "sales"."discount_amount" = "sales"."discount_value")
        or ("sales"."discount_type" = 'percent' and "sales"."discount_value" between 1 and 100 and "sales"."discount_amount" >= 0)),
	CONSTRAINT "sales_amounts_check" CHECK ("sales"."subtotal" > 0 and "sales"."discount_amount" <= "sales"."subtotal" and "sales"."total" = "sales"."subtotal" - "sales"."discount_amount"),
	CONSTRAINT "sales_cash_check" CHECK (("sales"."payment_method" = 'cash' and "sales"."cash_received" is not null and "sales"."cash_received" >= "sales"."total" and "sales"."change_given" = "sales"."cash_received" - "sales"."total")
        or ("sales"."payment_method" = 'bank_transfer' and "sales"."cash_received" is null and "sales"."change_given" is null)),
	CONSTRAINT "sales_cancel_check" CHECK (("sales"."status" = 'completed' and "sales"."cancelled_at" is null and "sales"."cancelled_by" is null and "sales"."cancel_reason" is null)
        or ("sales"."status" = 'cancelled' and "sales"."cancelled_at" is not null and "sales"."cancelled_by" is not null and length(trim(coalesce("sales"."cancel_reason", ''))) > 0))
);
--> statement-breakpoint
ALTER TABLE "sales" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_tax_rate_id_tax_rates_id_fk" FOREIGN KEY ("tax_rate_id") REFERENCES "public"."tax_rates"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_tax_lines" ADD CONSTRAINT "sale_tax_lines_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_tax_lines" ADD CONSTRAINT "sale_tax_lines_tax_rate_id_tax_rates_id_fk" FOREIGN KEY ("tax_rate_id") REFERENCES "public"."tax_rates"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_created_by_user_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_cancelled_by_user_profiles_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."user_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sale_items_sale_idx" ON "sale_items" USING btree ("sale_id","position");--> statement-breakpoint
CREATE INDEX "sale_items_product_idx" ON "sale_items" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sale_items_sale_product_idx" ON "sale_items" USING btree ("sale_id","product_id");--> statement-breakpoint
CREATE INDEX "sales_created_at_idx" ON "sales" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "sales_customer_idx" ON "sales" USING btree ("customer_id");--> statement-breakpoint
-- Sales are financial records. They are never deleted, and the only change allowed after
-- the sale is cancelling it (completed -> cancelled, with who, when and why).
CREATE FUNCTION "public"."protect_sales"() RETURNS trigger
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
	IF (to_jsonb(NEW) - 'status' - 'cancelled_at' - 'cancelled_by' - 'cancel_reason')
		IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'cancelled_at' - 'cancelled_by' - 'cancel_reason') THEN
		RAISE EXCEPTION 'a sale can only be cancelled, not edited';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "sales_protect"
BEFORE UPDATE OR DELETE ON "public"."sales"
FOR EACH ROW EXECUTE FUNCTION "public"."protect_sales"();
--> statement-breakpoint
-- The lines and tax lines of a sale never change.
CREATE FUNCTION "public"."prevent_sale_lines_modification"() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
	RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "sale_items_append_only"
BEFORE UPDATE OR DELETE ON "public"."sale_items"
FOR EACH ROW EXECUTE FUNCTION "public"."prevent_sale_lines_modification"();
--> statement-breakpoint
CREATE TRIGGER "sale_tax_lines_append_only"
BEFORE UPDATE OR DELETE ON "public"."sale_tax_lines"
FOR EACH ROW EXECUTE FUNCTION "public"."prevent_sale_lines_modification"();