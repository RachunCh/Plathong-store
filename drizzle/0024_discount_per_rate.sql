CREATE TABLE "sale_discounts" (
	"sale_id" uuid NOT NULL,
	"tax_rate_id" uuid NOT NULL,
	"tax_rate_percentage" numeric(5, 2) NOT NULL,
	"type" text NOT NULL,
	"value" integer NOT NULL,
	"amount" integer NOT NULL,
	CONSTRAINT "sale_discounts_sale_id_tax_rate_id_pk" PRIMARY KEY("sale_id","tax_rate_id"),
	CONSTRAINT "sale_discounts_type_check" CHECK ("sale_discounts"."type" in ('amount', 'percent')),
	CONSTRAINT "sale_discounts_consistent_check" CHECK (("sale_discounts"."type" = 'amount' and "sale_discounts"."value" > 0 and "sale_discounts"."amount" = "sale_discounts"."value")
        or ("sale_discounts"."type" = 'percent' and "sale_discounts"."value" between 1 and 100 and "sale_discounts"."amount" >= 0))
);
--> statement-breakpoint
ALTER TABLE "sale_discounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sales" DROP CONSTRAINT "sales_free_check";--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "discount_note" text;--> statement-breakpoint
ALTER TABLE "sale_discounts" ADD CONSTRAINT "sale_discounts_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_discounts" ADD CONSTRAINT "sale_discounts_tax_rate_id_tax_rates_id_fk" FOREIGN KEY ("tax_rate_id") REFERENCES "public"."tax_rates"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_discount_note_check" CHECK ("sales"."discount_note" is null or length(trim("sales"."discount_note")) > 0);--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_free_check" CHECK (("sales"."free_reason" is null and "sales"."free_note" is null)
        or ("sales"."free_reason" in ('gift', 'manufacturer') and ("sales"."free_note" is null or length(trim("sales"."free_note")) > 0))
        or ("sales"."free_reason" = 'other' and length(trim(coalesce("sales"."free_note", ''))) > 0));
--> statement-breakpoint
-- The discount of a sale is kept per tax rate. Like the lines, it never changes, except that an edit of an
-- editable order may delete it to write the new one; the note of the discount changes with such an edit.
CREATE TRIGGER "sale_discounts_append_only"
BEFORE UPDATE OR DELETE ON "public"."sale_discounts"
FOR EACH ROW EXECUTE FUNCTION "public"."prevent_sale_lines_modification"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."protect_sales"() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
	editing boolean := false;
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'sales can not be deleted; cancel the sale instead';
	END IF;
	IF OLD.status = 'cancelled' THEN
		RAISE EXCEPTION 'a cancelled sale can not be changed';
	END IF;
	-- An edit changes the amounts of the order and counts up its revision, nothing else.
	IF "public"."sale_is_editable"(OLD.id) AND NEW.revision = OLD.revision + 1 THEN
		editing := true;
	END IF;
	IF editing THEN
		IF (to_jsonb(NEW) - 'status' - 'cancelled_at' - 'cancelled_by' - 'cancel_reason'
				- 'carrier' - 'tracking_number' - 'delivery_status' - 'shipped_at' - 'delivered_at'
				- 'subtotal' - 'discount_type' - 'discount_value' - 'discount_amount' - 'discount_note' - 'total'
				- 'free_reason' - 'free_note' - 'revision' - 'revised_at' - 'revised_by')
			IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'cancelled_at' - 'cancelled_by' - 'cancel_reason'
				- 'carrier' - 'tracking_number' - 'delivery_status' - 'shipped_at' - 'delivered_at'
				- 'subtotal' - 'discount_type' - 'discount_value' - 'discount_amount' - 'discount_note' - 'total'
				- 'free_reason' - 'free_note' - 'revision' - 'revised_at' - 'revised_by') THEN
			RAISE EXCEPTION 'an edit can only change the items, amounts and discount of a sale';
		END IF;
		IF NEW.status <> OLD.status OR NEW.delivery_status IS DISTINCT FROM OLD.delivery_status THEN
			RAISE EXCEPTION 'an edit can not change the status of a sale';
		END IF;
		RETURN NEW;
	END IF;
	IF NEW.revision IS DISTINCT FROM OLD.revision OR NEW.revised_at IS DISTINCT FROM OLD.revised_at OR NEW.revised_by IS DISTINCT FROM OLD.revised_by THEN
		RAISE EXCEPTION 'the revision of a sale can only change when its items are edited';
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
