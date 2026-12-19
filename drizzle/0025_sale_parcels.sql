CREATE TABLE "sale_parcels" (
	"sale_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"kind" text NOT NULL,
	"delivery_fee" integer NOT NULL,
	"extra_fee" integer,
	CONSTRAINT "sale_parcels_sale_id_position_pk" PRIMARY KEY("sale_id","position"),
	CONSTRAINT "sale_parcels_kind_check" CHECK ("sale_parcels"."kind" in ('cool', 'freeze', 'normal')),
	CONSTRAINT "sale_parcels_delivery_fee_check" CHECK ("sale_parcels"."delivery_fee" > 0),
	CONSTRAINT "sale_parcels_extra_fee_check" CHECK (("sale_parcels"."kind" = 'normal' and "sale_parcels"."extra_fee" is null) or ("sale_parcels"."kind" in ('cool', 'freeze') and "sale_parcels"."extra_fee" is not null and "sale_parcels"."extra_fee" > 0))
);
--> statement-breakpoint
ALTER TABLE "sale_parcels" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sale_parcels" ADD CONSTRAINT "sale_parcels_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
-- The parcels of a sale never change, except that an edit of an editable order (see 0021) may delete them to
-- write the new ones.
CREATE TRIGGER "sale_parcels_append_only"
BEFORE UPDATE OR DELETE ON "public"."sale_parcels"
FOR EACH ROW EXECUTE FUNCTION "public"."prevent_sale_lines_modification"();
