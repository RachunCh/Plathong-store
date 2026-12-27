ALTER TABLE "sales" ADD COLUMN "print_note" text;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_print_note_check" CHECK ("sales"."print_note" is null or length(trim("sales"."print_note")) between 1 and 300);
--> statement-breakpoint
-- The note for the customer changes with an edit of an editable order, like the discount note.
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
				- 'subtotal' - 'discount_type' - 'discount_value' - 'discount_amount' - 'discount_note' - 'print_note' - 'total'
				- 'free_reason' - 'free_note' - 'revision' - 'revised_at' - 'revised_by')
			IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'cancelled_at' - 'cancelled_by' - 'cancel_reason'
				- 'carrier' - 'tracking_number' - 'delivery_status' - 'shipped_at' - 'delivered_at'
				- 'subtotal' - 'discount_type' - 'discount_value' - 'discount_amount' - 'discount_note' - 'print_note' - 'total'
				- 'free_reason' - 'free_note' - 'revision' - 'revised_at' - 'revised_by') THEN
			RAISE EXCEPTION 'an edit can only change the items, amounts, discount and note of a sale';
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
