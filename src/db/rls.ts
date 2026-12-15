import { AsyncLocalStorage } from 'node:async_hooks';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool, PoolClient } from 'pg';
import * as schema from './schema.ts';

export type AppDb = NodePgDatabase<typeof schema>;

export interface RlsContextStore {
  db: AppDb;
  scope: 'tenant' | 'global';
  tenantId: number | null;
  pool: Pool;
}

export const rlsTxStorage = new AsyncLocalStorage<RlsContextStore>();

const RLS_ROLE = 'siberica_rls_runtime';
const SAFE_PG_ROLE_REGEX = /^[a-z][a-z0-9_]{1,45}$/;
const RESERVED_DDL_OR_SYSTEM_ROLES = new Set([
  'postgres',
  'root',
  'rdsadmin',
  'cloudsqlsuperuser',
  'supabase_admin',
  'siberica_migration',
  RLS_ROLE,
]);

export interface DbRolePrivilegeReport {
  currentUser: string;
  isSuperuser: boolean;
  canCreateDb: boolean;
  canCreateRole: boolean;
  canBypassRls: boolean;
  canAlterSchemaPublic: boolean;
  isNonRootAppOnly: boolean;
  sslActive: boolean;
  postgresVersion: string;
  databaseName: string;
}

export const STRICT_TENANT_RLS_TABLES = [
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
  'flash_offers',
  'guest_profiles',
  'staff_shifts',
  'message_deliveries',
  'subscription_invoices',
  'plan_change_requests',
  'ai_usage_logs',
  'brain_configs',
  'brain_decisions',
] as const;

export const NULLABLE_TENANT_RLS_TABLES = [
  'audit_logs',
  'error_reports',
  'password_reset_codes',
] as const;

let rlsStatus = {
  initialized: false,
  policiesApplied: false,
  runtimeRoleActive: false,
  protectedTables: 0,
  lastError: null as string | null,
};

export function getPostgresRlsStatus() {
  return { ...rlsStatus };
}

export async function ensurePostgresRlsPolicies(
  migrationPool: Pool,
  appUserToGrant?: string,
  migrationRoleName?: string,
): Promise<typeof rlsStatus> {
  const client = await migrationPool.connect();
  try {
    let runtimeRoleActive = false;
    try {
      const preMemberRes = await client.query<{ is_member: boolean }>(
        `SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${RLS_ROLE}') THEN pg_has_role(current_user, '${RLS_ROLE}', 'MEMBER') ELSE false END AS is_member`,
      );
      if (preMemberRes.rows[0]?.is_member) {
        runtimeRoleActive = true;
      }
    } catch {
      // Ignore pre-check error
    }

    try {
      await client.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${RLS_ROLE}') THEN
            CREATE ROLE ${RLS_ROLE} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
          END IF;
        END $$;
      `);
      await client.query(`GRANT ${RLS_ROLE} TO CURRENT_USER`);
      await client.query(`GRANT USAGE ON SCHEMA public TO ${RLS_ROLE}`);
      await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${RLS_ROLE}`);
      await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${RLS_ROLE}`);
      await client.query(
        `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${RLS_ROLE}`,
      );
      await client.query(
        `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${RLS_ROLE}`,
      );
      runtimeRoleActive = true;
    } catch (roleErr) {
      if (!runtimeRoleActive) {
        console.warn(
          '[SIBERICA RLS] No se pudo crear/asignar rol sin superusuario para RLS (usando políticas por contexto):',
          roleErr instanceof Error ? roleErr.message : String(roleErr),
        );
      }
    }

    if (runtimeRoleActive) {
      await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${RLS_ROLE}`).catch(() => {});
      await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${RLS_ROLE}`).catch(() => {});
    }

    // Ensure the operational app role (e.g. siberica_app) has strict DML-only access (SELECT/INSERT/UPDATE/DELETE)
    // and NEVER has DDL/CREATE privileges on schema public when separated from the migration role.
    const cleanAppRole = String(appUserToGrant || '').trim().toLowerCase();
    const cleanMigRole = String(migrationRoleName || '').trim().toLowerCase();
    if (
      cleanAppRole &&
      SAFE_PG_ROLE_REGEX.test(cleanAppRole) &&
      !RESERVED_DDL_OR_SYSTEM_ROLES.has(cleanAppRole) &&
      cleanAppRole !== cleanMigRole
    ) {
      try {
        const roleExists = await client.query<{ ok: number }>(
          'SELECT 1 AS ok FROM pg_roles WHERE rolname = $1',
          [cleanAppRole],
        );
        if (roleExists.rows.length > 0) {
          const grantStmts = await client.query<{
            s0: string;
            s0b: string;
            s1: string;
            s2: string;
            s3: string;
            s4: string;
            s5: string;
            s6: string;
          }>(
            `SELECT
              'REVOKE CREATE ON SCHEMA public FROM PUBLIC' AS s0,
              format('REVOKE CREATE ON SCHEMA public FROM %I', $1::text) AS s0b,
              format('GRANT USAGE ON SCHEMA public TO %I', $1::text) AS s1,
              format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %I', $1::text) AS s2,
              format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO %I', $1::text) AS s3,
              format('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', $1::text) AS s4,
              format('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO %I', $1::text) AS s5,
              format('GRANT ${RLS_ROLE} TO %I', $1::text) AS s6`,
            [cleanAppRole],
          );
          const row = grantStmts.rows[0];
          if (row) {
            await client.query(row.s0).catch(() => {});
            await client.query(row.s0b).catch(() => {});
            await client.query(row.s1);
            await client.query(row.s2);
            await client.query(row.s3);
            await client.query(row.s4).catch(() => {});
            await client.query(row.s5).catch(() => {});
            if (runtimeRoleActive) {
              await client.query(row.s6).catch(() => {});
            }
          }
        }
      } catch {
        // Non-fatal if current migration user lacks admin grant privileges on pre-existing role
      }
    }

    const expectedRlsTables = ['tenants', ...STRICT_TENANT_RLS_TABLES, ...NULLABLE_TENANT_RLS_TABLES];
    const ownerCheck = await client.query<{ can_alter_tenants: boolean }>(
      `SELECT EXISTS (
        SELECT 1 FROM pg_tables t
        JOIN pg_roles r ON r.rolname = current_user
        WHERE t.schemaname = 'public' AND t.tablename = 'tenants' AND (r.rolsuper OR t.tableowner = current_user)
      ) AS can_alter_tenants`,
    );

    let protectedCount = 0;
    if (!ownerCheck.rows[0]?.can_alter_tenants) {
      const existingPolicies = await client.query<{ tablename: string }>(
        `SELECT t.tablename
         FROM pg_tables t
         JOIN pg_policies p ON p.schemaname = t.schemaname AND p.tablename = t.tablename
         WHERE t.schemaname = 'public'
           AND t.rowsecurity = true
           AND p.policyname IN ('siberica_tenant_isolation_policy', 'restia_tenant_isolation_policy')
           AND t.tablename = ANY($1::text[])`,
        [expectedRlsTables],
      );
      protectedCount = existingPolicies.rows.length;
      if (protectedCount < expectedRlsTables.length) {
        throw new Error(
          `El rol "${migrationRoleName || 'actual'}" no es propietario de las tablas y faltan políticas RLS (${protectedCount}/${expectedRlsTables.length}).`,
        );
      }
    } else {
      await client.query(`ALTER TABLE tenants ENABLE ROW LEVEL SECURITY`);
      await client.query(`ALTER TABLE tenants FORCE ROW LEVEL SECURITY`);
      await client.query(`DROP POLICY IF EXISTS restia_tenant_isolation_policy ON tenants`);
      await client.query(`DROP POLICY IF EXISTS siberica_tenant_isolation_policy ON tenants`);
      await client.query(`
        CREATE POLICY siberica_tenant_isolation_policy ON tenants
        USING (
          (current_user <> '${RLS_ROLE}' AND current_setting('app.rls_bypass', true) IS DISTINCT FROM 'off')
          OR id = NULLIF(current_setting('app.current_tenant_id', true), '')::integer
        )
        WITH CHECK (
          (current_user <> '${RLS_ROLE}' AND current_setting('app.rls_bypass', true) IS DISTINCT FROM 'off')
          OR id = NULLIF(current_setting('app.current_tenant_id', true), '')::integer
        )
      `);
      protectedCount += 1;

      for (const tableName of STRICT_TENANT_RLS_TABLES) {
        await client.query(`ALTER TABLE "${tableName}" ENABLE ROW LEVEL SECURITY`);
        await client.query(`ALTER TABLE "${tableName}" FORCE ROW LEVEL SECURITY`);
        await client.query(`DROP POLICY IF EXISTS restia_tenant_isolation_policy ON "${tableName}"`);
        await client.query(`DROP POLICY IF EXISTS siberica_tenant_isolation_policy ON "${tableName}"`);
        await client.query(`
          CREATE POLICY siberica_tenant_isolation_policy ON "${tableName}"
          USING (
            (current_user <> '${RLS_ROLE}' AND current_setting('app.rls_bypass', true) IS DISTINCT FROM 'off')
            OR tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::integer
          )
          WITH CHECK (
            (current_user <> '${RLS_ROLE}' AND current_setting('app.rls_bypass', true) IS DISTINCT FROM 'off')
            OR tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::integer
          )
        `);
        protectedCount += 1;
      }

      for (const tableName of NULLABLE_TENANT_RLS_TABLES) {
        await client.query(`ALTER TABLE "${tableName}" ENABLE ROW LEVEL SECURITY`);
        await client.query(`ALTER TABLE "${tableName}" FORCE ROW LEVEL SECURITY`);
        await client.query(`DROP POLICY IF EXISTS restia_tenant_isolation_policy ON "${tableName}"`);
        await client.query(`DROP POLICY IF EXISTS siberica_tenant_isolation_policy ON "${tableName}"`);
        await client.query(`
          CREATE POLICY siberica_tenant_isolation_policy ON "${tableName}"
          USING (
            (current_user <> '${RLS_ROLE}' AND current_setting('app.rls_bypass', true) IS DISTINCT FROM 'off')
            OR tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::integer
          )
          WITH CHECK (
            (current_user <> '${RLS_ROLE}' AND current_setting('app.rls_bypass', true) IS DISTINCT FROM 'off')
            OR tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::integer
          )
        `);
        protectedCount += 1;
      }
    }

    rlsStatus = {
      initialized: true,
      policiesApplied: true,
      runtimeRoleActive,
      protectedTables: protectedCount,
      lastError: null,
    };
    console.log(
      `[SIBERICA RLS] Row-Level Security activo en ${protectedCount} tablas multi-tenant (rol runtime: ${runtimeRoleActive ? RLS_ROLE : 'solo política'}).`,
    );
    return getPostgresRlsStatus();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    rlsStatus = {
      initialized: true,
      policiesApplied: false,
      runtimeRoleActive: false,
      protectedTables: 0,
      lastError: message,
    };
    console.warn('[SIBERICA RLS] Advertencia aplicando políticas RLS:', message);
    return getPostgresRlsStatus();
  } finally {
    client.release();
  }
}

export async function inspectDatabaseRolePrivileges(pool: Pool): Promise<DbRolePrivilegeReport> {
  const client = await pool.connect();
  try {
    const metaRes = await client.query<{
      current_user: string;
      database_name: string;
      pg_version: string;
      can_create_public: boolean;
      rolsuper: boolean;
      rolcreatedb: boolean;
      rolcreaterole: boolean;
      rolbypassrls: boolean;
    }>(`
      SELECT
        current_user AS current_user,
        current_database() AS database_name,
        split_part(version(), ' on ', 1) AS pg_version,
        has_schema_privilege(current_user, 'public', 'CREATE') AS can_create_public,
        r.rolsuper,
        r.rolcreatedb,
        r.rolcreaterole,
        r.rolbypassrls
      FROM pg_roles r
      WHERE r.rolname = current_user
      LIMIT 1
    `);

    const row = metaRes.rows[0];
    let sslActive = false;
    try {
      const sslRes = await client.query<{ ssl: boolean }>(
        'SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid() LIMIT 1',
      );
      if (sslRes.rows[0]) sslActive = Boolean(sslRes.rows[0].ssl);
    } catch {
      sslActive = false;
    }

    const isSuperuser = Boolean(row?.rolsuper);
    const canCreateDb = Boolean(row?.rolcreatedb);
    const canCreateRole = Boolean(row?.rolcreaterole);
    const canBypassRls = Boolean(row?.rolbypassrls);
    const canAlterSchemaPublic = Boolean(row?.can_create_public);

    return {
      currentUser: row?.current_user || 'unknown',
      isSuperuser,
      canCreateDb,
      canCreateRole,
      canBypassRls,
      canAlterSchemaPublic,
      isNonRootAppOnly:
        !isSuperuser && !canCreateDb && !canCreateRole && !canBypassRls && !canAlterSchemaPublic,
      sslActive,
      postgresVersion: row?.pg_version || 'PostgreSQL',
      databaseName: row?.database_name || 'siberica',
    };
  } finally {
    client.release();
  }
}

async function resetRlsSessionClient(client: PoolClient): Promise<boolean> {
  try {
    await client.query(
      `RESET ROLE; SELECT set_config('app.rls_bypass', '', false), set_config('app.current_tenant_id', '', false)`,
    );
    return false;
  } catch {
    return true;
  }
}

export async function runWithTenantRls<T>(
  pool: Pool,
  tenantId: number,
  fn: () => Promise<T>,
  shouldRollback?: () => boolean,
): Promise<T> {
  if (!Number.isInteger(tenantId) || tenantId <= 0) {
    throw new Error('Se requiere tenantId válido para contexto RLS.');
  }

  const existing = rlsTxStorage.getStore();
  if (
    existing &&
    existing.pool === pool &&
    existing.scope === 'tenant' &&
    existing.tenantId === tenantId
  ) {
    return fn();
  }

  const client: PoolClient = await pool.connect();
  let destroyClient = false;

  try {
    await client.query('BEGIN');
    if (rlsStatus.runtimeRoleActive) {
      await client.query(`SET LOCAL ROLE ${RLS_ROLE}`);
    }
    await client.query(`SELECT set_config('app.rls_bypass', 'off', true)`);
    await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [String(tenantId)]);

    const scopedDb = drizzle(client, { schema });
    const result = await rlsTxStorage.run(
      { db: scopedDb, scope: 'tenant', tenantId, pool },
      fn,
    );

    if (shouldRollback?.()) {
      await client.query('ROLLBACK').catch(() => {
        destroyClient = true;
      });
    } else {
      await client.query('COMMIT');
    }
    if (!destroyClient) {
      destroyClient = await resetRlsSessionClient(client);
    }
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {
      destroyClient = true;
    });
    if (!destroyClient) {
      destroyClient = await resetRlsSessionClient(client);
    }
    throw err;
  } finally {
    client.release(destroyClient);
  }
}

export async function runWithGlobalRls<T>(pool: Pool, fn: () => Promise<T>): Promise<T> {
  const existing = rlsTxStorage.getStore();
  if (existing?.scope === 'tenant') {
    throw new Error(
      'No se puede escalar a contexto global dentro de una transacción aislada por restaurante.',
    );
  }
  if (existing && existing.pool === pool && existing.scope === 'global') {
    return fn();
  }

  const client = await pool.connect();
  let destroyClient = false;
  try {
    await client.query('BEGIN');
    await client.query(`RESET ROLE`);
    await client.query(`SELECT set_config('app.rls_bypass', 'on', true)`);
    await client.query(`SELECT set_config('app.current_tenant_id', '', true)`);
    const scopedDb = drizzle(client, { schema });
    const result = await rlsTxStorage.run(
      { db: scopedDb, scope: 'global', tenantId: null, pool },
      fn,
    );
    await client.query('COMMIT');
    destroyClient = await resetRlsSessionClient(client);
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {
      destroyClient = true;
    });
    if (!destroyClient) {
      destroyClient = await resetRlsSessionClient(client);
    }
    throw err;
  } finally {
    client.release(destroyClient);
  }
}
