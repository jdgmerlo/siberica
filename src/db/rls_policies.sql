-- SIBERICA PostgreSQL Row-Level Security (RLS) Idempotent Policy Script
-- Se aplica automáticamente mediante ensurePostgresRlsPolicies() usando el rol Root/Admin,
-- compatible tanto con rol Root como con rol operativo no-root (ej. siberica_app).

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siberica_rls_runtime') THEN
    CREATE ROLE siberica_rls_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END $$;

GRANT siberica_rls_runtime TO CURRENT_USER;
GRANT USAGE ON SCHEMA public TO siberica_rls_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO siberica_rls_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO siberica_rls_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO siberica_rls_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO siberica_rls_runtime;

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS restia_tenant_isolation_policy ON tenants;
DROP POLICY IF EXISTS siberica_tenant_isolation_policy ON tenants;
CREATE POLICY siberica_tenant_isolation_policy ON tenants
USING (
  (current_user <> 'siberica_rls_runtime' AND current_setting('app.rls_bypass', true) IS DISTINCT FROM 'off')
  OR id = NULLIF(current_setting('app.current_tenant_id', true), '')::integer
)
WITH CHECK (
  (current_user <> 'siberica_rls_runtime' AND current_setting('app.rls_bypass', true) IS DISTINCT FROM 'off')
  OR id = NULLIF(current_setting('app.current_tenant_id', true), '')::integer
);

DO $$
DECLARE
  tbl text;
  tenant_tables text[] := ARRAY[
    'branches',
    'dining_rooms',
    'tables',
    'categories',
    'products',
    'memberships',
    'qr_sessions',
    'orders',
    'table_requests',
    'fiscal_configs',
    'cash_registers',
    'cash_movements',
    'invoices',
    'fiscal_closures',
    'reservations',
    'rag_knowledge_chunks',
    'ingredients',
    'product_recipes',
    'stock_movements',
    'guest_feedbacks',
    'waitlist_entries',
    'qr_payment_intents',
    'suppliers',
    'purchase_orders',
    'promotions',
    'guest_profiles',
    'staff_shifts',
    'message_deliveries',
    'subscription_invoices',
    'plan_change_requests',
    'ai_usage_logs',
    'audit_logs',
    'error_reports',
    'password_reset_codes'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS restia_tenant_isolation_policy ON %I', tbl);
    EXECUTE format('DROP POLICY IF EXISTS siberica_tenant_isolation_policy ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY siberica_tenant_isolation_policy ON %I ' ||
      'USING ((current_user <> ''siberica_rls_runtime'' AND current_setting(''app.rls_bypass'', true) IS DISTINCT FROM ''off'') OR tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::integer) ' ||
      'WITH CHECK ((current_user <> ''siberica_rls_runtime'' AND current_setting(''app.rls_bypass'', true) IS DISTINCT FROM ''off'') OR tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::integer)',
      tbl
    );
  END LOOP;
END $$;

COMMIT;
