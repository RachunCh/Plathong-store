CREATE TABLE "product_set_items" (
	"set_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"price" integer NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "product_set_items_set_id_product_id_pk" PRIMARY KEY("set_id","product_id"),
	CONSTRAINT "product_set_items_quantity_check" CHECK ("product_set_items"."quantity" between 1 and 99),
	CONSTRAINT "product_set_items_price_check" CHECK ("product_set_items"."price" > 0)
);
--> statement-breakpoint
ALTER TABLE "product_set_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "product_sets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name_th" text NOT NULL,
	"name_ja" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_sets_names_check" CHECK (length(trim("product_sets"."name_th")) > 0 and length(trim("product_sets"."name_ja")) > 0)
);
--> statement-breakpoint
ALTER TABLE "product_sets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sale_items" DROP CONSTRAINT "sale_items_source_check";--> statement-breakpoint
DROP INDEX "sale_items_sale_product_idx";--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "set_id" uuid;--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "set_name_th" text;--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "set_name_ja" text;--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "set_count" integer;--> statement-breakpoint
ALTER TABLE "product_set_items" ADD CONSTRAINT "product_set_items_set_id_product_sets_id_fk" FOREIGN KEY ("set_id") REFERENCES "public"."product_sets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_set_items" ADD CONSTRAINT "product_set_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_set_items_product_idx" ON "product_set_items" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_sets_name_th_lower_idx" ON "product_sets" USING btree (lower("name_th"));--> statement-breakpoint
CREATE UNIQUE INDEX "product_sets_name_ja_lower_idx" ON "product_sets" USING btree (lower("name_ja"));--> statement-breakpoint
CREATE UNIQUE INDEX "sale_items_sale_product_idx" ON "sale_items" USING btree ("sale_id","product_id",coalesce("pack_id", '00000000-0000-0000-0000-000000000000'::uuid),coalesce("set_id", '00000000-0000-0000-0000-000000000000'::uuid),("price_source" = 'free'));--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_set_check" CHECK (("sale_items"."set_id" is null and "sale_items"."set_name_th" is null and "sale_items"."set_name_ja" is null and "sale_items"."set_count" is null and "sale_items"."price_source" <> 'set')
        or ("sale_items"."set_id" is not null and "sale_items"."set_name_th" is not null and "sale_items"."set_name_ja" is not null and "sale_items"."set_count" > 0 and "sale_items"."price_source" = 'set'
            and "sale_items"."pack_id" is null and not "sale_items"."sold_by_weight"));--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_source_check" CHECK ("sale_items"."price_source" in ('standard', 'group', 'free', 'set'));