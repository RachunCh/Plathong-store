CREATE TABLE "sale_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sale_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"edited_by" uuid NOT NULL,
	"edited_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sale_revisions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "revised_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "revised_by" uuid;--> statement-breakpoint
ALTER TABLE "sale_revisions" ADD CONSTRAINT "sale_revisions_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_revisions" ADD CONSTRAINT "sale_revisions_edited_by_user_profiles_id_fk" FOREIGN KEY ("edited_by") REFERENCES "public"."user_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sale_revisions_sale_revision_idx" ON "sale_revisions" USING btree ("sale_id","revision");--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_revised_by_user_profiles_id_fk" FOREIGN KEY ("revised_by") REFERENCES "public"."user_profiles"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
-- A cash-on-delivery order that has not shipped may have its items changed. The edit code says
-- which sale it is changing with `set_config('app.sale_edit', <sale id>, true)` (for that
-- transaction only); the protections below then let exactly that sale's amounts and lines be
-- replaced, and only while it is completed, cash on delivery and still "preparing".
CREATE OR REPLACE FUNCTION "public"."sale_is_editable"("p_sale_id" uuid) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = ''
AS $$
	SELECT current_setting('app.sale_edit', true) = "p_sale_id"::text
		AND EXISTS (
			SELECT 1 FROM "public"."sales" s
			WHERE s."id" = "p_sale_id" AND s."status" = 'completed' AND s."payment_method" = 'cod' AND s."delivery_status" = 'preparing'
		);
$$;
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
				- 'subtotal' - 'discount_type' - 'discount_value' - 'discount_amount' - 'total'
				- 'free_reason' - 'free_note' - 'revision' - 'revised_at' - 'revised_by')
			IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'cancelled_at' - 'cancelled_by' - 'cancel_reason'
				- 'carrier' - 'tracking_number' - 'delivery_status' - 'shipped_at' - 'delivered_at'
				- 'subtotal' - 'discount_type' - 'discount_value' - 'discount_amount' - 'total'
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
--> statement-breakpoint
-- The lines, tax lines and charges of a sale never change, except that an edit of an editable
-- order (see above) may delete them to write the new ones.
CREATE OR REPLACE FUNCTION "public"."prevent_sale_lines_modification"() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
	IF TG_OP = 'DELETE' AND "public"."sale_is_editable"(OLD.sale_id) THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."prevent_sale_revisions_modification"() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
	RAISE EXCEPTION 'sale_revisions is append-only';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "sale_revisions_append_only"
BEFORE UPDATE OR DELETE ON "public"."sale_revisions"
FOR EACH ROW EXECUTE FUNCTION "public"."prevent_sale_revisions_modification"();
