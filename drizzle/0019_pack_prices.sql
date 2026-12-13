CREATE TABLE "pack_names" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name_th" text NOT NULL,
	"name_ja" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pack_names_names_check" CHECK (length(trim("pack_names"."name_th")) > 0 and length(trim("pack_names"."name_ja")) > 0)
);
--> statement-breakpoint
ALTER TABLE "pack_names" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "product_pack_group_prices" (
	"pack_id" uuid NOT NULL,
	"customer_group_id" uuid NOT NULL,
	"price" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_pack_group_prices_pack_id_customer_group_id_pk" PRIMARY KEY("pack_id","customer_group_id"),
	CONSTRAINT "product_pack_group_prices_price_check" CHECK ("product_pack_group_prices"."price" > 0)
);
--> statement-breakpoint
ALTER TABLE "product_pack_group_prices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "product_packs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"pack_name_id" uuid NOT NULL,
	"contents" numeric(9, 3) NOT NULL,
	"price" integer NOT NULL,
	"barcode" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_packs_barcode_unique" UNIQUE("barcode"),
	CONSTRAINT "product_packs_contents_check" CHECK ("product_packs"."contents" > 0 and "product_packs"."contents" <= 9999),
	CONSTRAINT "product_packs_price_check" CHECK ("product_packs"."price" > 0)
);
--> statement-breakpoint
ALTER TABLE "product_packs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP INDEX "sale_items_sale_product_idx";--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "pack_id" uuid;--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "pack_name_th" text;--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "pack_name_ja" text;--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "pack_contents" numeric(9, 3);--> statement-breakpoint
ALTER TABLE "sale_items" ADD COLUMN "pack_in_kg" boolean;--> statement-breakpoint
ALTER TABLE "product_pack_group_prices" ADD CONSTRAINT "product_pack_group_prices_pack_id_product_packs_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."product_packs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_pack_group_prices" ADD CONSTRAINT "product_pack_group_prices_customer_group_id_customer_groups_id_fk" FOREIGN KEY ("customer_group_id") REFERENCES "public"."customer_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_packs" ADD CONSTRAINT "product_packs_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_packs" ADD CONSTRAINT "product_packs_pack_name_id_pack_names_id_fk" FOREIGN KEY ("pack_name_id") REFERENCES "public"."pack_names"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pack_names_name_th_lower_idx" ON "pack_names" USING btree (lower("name_th"));--> statement-breakpoint
CREATE UNIQUE INDEX "pack_names_name_ja_lower_idx" ON "pack_names" USING btree (lower("name_ja"));--> statement-breakpoint
CREATE INDEX "product_pack_group_prices_group_idx" ON "product_pack_group_prices" USING btree ("customer_group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_packs_product_idx" ON "product_packs" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "product_packs_pack_name_idx" ON "product_packs" USING btree ("pack_name_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sale_items_sale_product_idx" ON "sale_items" USING btree ("sale_id","product_id",coalesce("pack_id", '00000000-0000-0000-0000-000000000000'::uuid));--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_pack_check" CHECK (("sale_items"."pack_id" is null and "sale_items"."pack_name_th" is null and "sale_items"."pack_name_ja" is null and "sale_items"."pack_contents" is null and "sale_items"."pack_in_kg" is null)
        or ("sale_items"."pack_id" is not null and "sale_items"."pack_name_th" is not null and "sale_items"."pack_name_ja" is not null and "sale_items"."pack_in_kg" is not null and "sale_items"."pack_contents" > 0 and not "sale_items"."sold_by_weight" and "sale_items"."quantity" = trunc("sale_items"."quantity")));--> statement-breakpoint
INSERT INTO "pack_names" ("name_th", "name_ja", "sort_order") VALUES
	('แพ็ค', 'パック', 1),
	('กล่อง', '箱', 2),
	('ถุง', '袋', 3),
	('โหล', 'ダース', 4),
	('ลัง', 'ケース', 5),
	('ชุด', 'セット', 6);
