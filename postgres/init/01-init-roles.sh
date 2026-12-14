#!/usr/bin/env bash
set -euo pipefail

# Inicializa los dos roles dedicados de SIBERICA en PostgreSQL:
# 1) siberica_migration: propietario de esquema, DDL, migraciones automáticas y RLS.
# 2) siberica_app: rol operativo sin privilegios DDL (solo SELECT/INSERT/UPDATE/DELETE).

MIG_USER="${SQL_MIGRATION_USER:-siberica_migration}"
MIG_PASS="${SQL_MIGRATION_PASSWORD:-${POSTGRES_PASSWORD:-siberica_migration_dev}}"
APP_USER="${SQL_USER:-siberica_app}"
APP_PASS="${SQL_PASSWORD:-${POSTGRES_PASSWORD:-siberica_app_dev}}"
DB_NAME="${POSTGRES_DB:-siberica}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$DB_NAME" \
  -v mig_user="$MIG_USER" \
  -v mig_pass="$MIG_PASS" \
  -v app_user="$APP_USER" \
  -v app_pass="$APP_PASS" \
  -v db_name="$DB_NAME" <<'EOSQL'
SELECT format(
  $q$
  DO $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = %L) THEN
      CREATE ROLE %I WITH LOGIN CREATEROLE PASSWORD %L;
    ELSE
      ALTER ROLE %I WITH LOGIN CREATEROLE PASSWORD %L;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = %L) THEN
      CREATE ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L;
    ELSE
      ALTER ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siberica_rls_runtime') THEN
      CREATE ROLE siberica_rls_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
    END IF;
  END $$;
  $q$,
  :'mig_user', :'mig_user', :'mig_pass', :'mig_user', :'mig_pass',
  :'app_user', :'app_user', :'app_pass', :'app_user', :'app_pass'
) \gexec

SELECT format('GRANT CONNECT, CREATE ON DATABASE %I TO %I', :'db_name', :'mig_user') \gexec
SELECT format('ALTER SCHEMA public OWNER TO %I', :'mig_user') \gexec
SELECT format('GRANT USAGE, CREATE ON SCHEMA public TO %I', :'mig_user') \gexec
SELECT format('GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO %I', :'mig_user') \gexec
SELECT format('GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO %I', :'mig_user') \gexec
SELECT format('GRANT siberica_rls_runtime TO %I WITH ADMIN OPTION', :'mig_user') \gexec

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SELECT format('REVOKE CREATE ON SCHEMA public FROM %I', :'app_user') \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO %I', :'db_name', :'app_user') \gexec
SELECT format('GRANT USAGE ON SCHEMA public TO %I', :'app_user') \gexec
SELECT format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %I', :'app_user') \gexec
SELECT format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO %I', :'app_user') \gexec
SELECT format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', :'mig_user', :'app_user') \gexec
SELECT format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO %I', :'mig_user', :'app_user') \gexec
SELECT format('GRANT siberica_rls_runtime TO %I', :'app_user') \gexec
EOSQL
