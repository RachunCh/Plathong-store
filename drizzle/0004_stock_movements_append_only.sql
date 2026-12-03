-- Stock history is append-only: reject UPDATE, DELETE and TRUNCATE for every role.
-- Corrections are made by adding a new movement, never by editing an old one.
CREATE FUNCTION "public"."prevent_stock_movements_modification"() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
	RAISE EXCEPTION 'stock_movements is append-only';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "stock_movements_no_update_delete"
BEFORE UPDATE OR DELETE ON "public"."stock_movements"
FOR EACH ROW EXECUTE FUNCTION "public"."prevent_stock_movements_modification"();
--> statement-breakpoint
CREATE TRIGGER "stock_movements_no_truncate"
BEFORE TRUNCATE ON "public"."stock_movements"
FOR EACH STATEMENT EXECUTE FUNCTION "public"."prevent_stock_movements_modification"();
