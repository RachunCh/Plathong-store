CREATE TABLE "store_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"company_name_ja" text NOT NULL,
	"company_name_en" text NOT NULL,
	"postal_code" text NOT NULL,
	"address_ja" text NOT NULL,
	"address_en" text NOT NULL,
	"phone" text NOT NULL,
	"email" text,
	"t_number" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_settings_single_row_check" CHECK ("store_settings"."id" = 1),
	CONSTRAINT "store_settings_t_number_check" CHECK ("store_settings"."t_number" is null or "store_settings"."t_number" ~ '^T[0-9]{13}$'),
	CONSTRAINT "store_settings_postal_code_check" CHECK ("store_settings"."postal_code" ~ '^[0-9]{3}-[0-9]{4}$')
);
--> statement-breakpoint
ALTER TABLE "store_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- The starting values, confirmed by the store owner. Edited later on the Settings screen.
INSERT INTO "store_settings" ("id", "company_name_ja", "company_name_en", "postal_code", "address_ja", "address_en", "phone", "email", "t_number")
VALUES (1, '株式会社 プラトーン・アジアンフード', 'Plathong Asian Food Co.,Ltd.', '290-0051', '千葉県市原市君塚2-13-11 パールグレイ1階', 'Chiba-ken, Ichihara-shi, Kimizuka 2-13-11, Parugurei 1F', '0436-23-1542', 'plathongstore@gmail.com', 'T9040001055774')
ON CONFLICT ("id") DO NOTHING;
