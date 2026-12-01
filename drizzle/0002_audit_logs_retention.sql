-- Allow deleting audit logs older than 1 year, and only through
-- public.purge_audit_logs(). The flag is transaction-local, and the age check
-- is enforced here so a caller cannot use the flag to delete recent rows.
CREATE OR REPLACE FUNCTION "public"."prevent_audit_logs_modification"() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
	IF TG_OP = 'DELETE'
		AND current_setting('app.audit_purge', true) = 'on'
		AND OLD.created_at < now() - interval '1 year' THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION 'audit_logs is append-only';
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."purge_audit_logs"() RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
	cutoff timestamptz := now() - interval '1 year';
	deleted_count bigint;
BEGIN
	PERFORM set_config('app.audit_purge', 'on', true);

	DELETE FROM "public"."audit_logs" WHERE created_at < cutoff;
	GET DIAGNOSTICS deleted_count = ROW_COUNT;

	PERFORM set_config('app.audit_purge', 'off', true);

	IF deleted_count > 0 THEN
		INSERT INTO "public"."audit_logs" (action, entity_type, after_data)
		VALUES (
			'audit_log.purge',
			'audit_logs',
			jsonb_build_object('deleted_count', deleted_count, 'older_than', cutoff)
		);
	END IF;

	RETURN deleted_count;
END;
$$;
--> statement-breakpoint
-- Functions in the public schema are callable through Supabase's API by default.
REVOKE ALL ON FUNCTION "public"."purge_audit_logs"() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
-- Schedule a daily purge at 03:00 JST (18:00 UTC) when pg_cron is available.
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
		CREATE EXTENSION IF NOT EXISTS pg_cron;
		PERFORM cron.schedule(
			'purge-audit-logs',
			'0 18 * * *',
			'SELECT public.purge_audit_logs()'
		);
	ELSE
		RAISE NOTICE 'pg_cron is not available; schedule public.purge_audit_logs() manually.';
	END IF;
END;
$$;
