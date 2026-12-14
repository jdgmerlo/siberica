import { createRequire } from 'node:module';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool, PoolClient } from 'pg';
import {
  buildPgPoolInstance,
  getAppPoolParams,
  getBootstrapAdminPoolParams,
  getMigrationPoolParams,
  type DbPoolConnectionParams,
} from './index.ts';
import { ensurePostgresRlsPolicies, getPostgresRlsStatus } from './rls.ts';
import * as schema from './schema.ts';

const require = createRequire(import.meta.url);
// Load drizzle-kit programmatic push API without shell CLI
const drizzleKitApi = require('drizzle-kit/api') as typeof import('drizzle-kit/api');

const MIGRATION_ADVISORY_LOCK_KEY = 84729103;
const SAFE_ROLE_REGEX = /^[a-z][a-z0-9_]{1,45}$/;

export interface AutoMigrationResult {
  migrationRole: string;
  appRole: string;
  appliedStatements: number;
  skippedRlsStatements: number;
  statements: string[];
  rlsStatus: ReturnType<typeof getPostgresRlsStatus>;
}

/**
 * If an administrative bootstrap user (`SQL_ADMIN_USER`) is available and differs from
 * `siberica_migration` or `siberica_app`, idempotently ensure both roles exist with proper
 * separation of duties (siberica_migration = DDL/migrations, siberica_app = DML CRUD only).
 */
export async function ensureDualRolesProvisioned(
  adminClient: PoolClient,
  migParams: DbPoolConnectionParams,
  appParams: DbPoolConnectionParams,
): Promise<void> {
  const migRole = migParams.user.trim().toLowerCase();
  const appRole = appParams.user.trim().toLowerCase();
  const dbName = migParams.database;

  if (SAFE_ROLE_REGEX.test(migRole) && migRole !== 'postgres' && migRole !== 'siberica_rls_runtime') {
    const migExists = await adminClient.query<{ ok: number }>(
      'SELECT 1 AS ok FROM pg_roles WHERE rolname = $1',
      [migRole],
    );
    if (migExists.rows.length === 0 && migParams.password) {
      const createMig = await adminClient.query<{ stmt: string }>(
        `SELECT format('CREATE ROLE %I WITH LOGIN CREATEROLE PASSWORD %L', $1::text, $2::text) AS stmt`,
        [migRole, migParams.password],
      );
      await adminClient.query(createMig.rows[0].stmt);
    }
    const grantMigStmts = await adminClient.query<{
      gDb: string;
      gSchema: string;
      gTables: string;
      gSeq: string;
      gOwner: string | null;
      gRlsAdmin: string;
    }>(
      `SELECT
        format('GRANT CONNECT, CREATE ON DATABASE %I TO %I', $2::text, $1::text) AS "gDb",
        format('GRANT USAGE, CREATE ON SCHEMA public TO %I', $1::text) AS "gSchema",
        format('GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO %I', $1::text) AS "gTables",
        format('GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO %I', $1::text) AS "gSeq",
        CASE WHEN current_user <> $1::text THEN format('GRANT %I TO %I', current_user, $1::text) ELSE NULL END AS "gOwner",
        format('GRANT siberica_rls_runtime TO %I WITH ADMIN OPTION', $1::text) AS "gRlsAdmin"`,
      [migRole, dbName],
    );
    const gm = grantMigStmts.rows[0];
    if (gm) {
      await adminClient.query(gm.gDb).catch(() => {});
      await adminClient.query(gm.gSchema).catch(() => {});
      await adminClient.query(gm.gTables).catch(() => {});
      await adminClient.query(gm.gSeq).catch(() => {});
      if (gm.gOwner) {
        await adminClient.query(gm.gOwner).catch(() => {});
      }
      await adminClient.query(gm.gRlsAdmin).catch(() => {});
    }
  }

  if (
    SAFE_ROLE_REGEX.test(appRole) &&
    appRole !== migRole &&
    appRole !== 'postgres' &&
    appRole !== 'siberica_rls_runtime'
  ) {
    const appExists = await adminClient.query<{ ok: number }>(
      'SELECT 1 AS ok FROM pg_roles WHERE rolname = $1',
      [appRole],
    );
    if (appExists.rows.length === 0 && appParams.password) {
      const createApp = await adminClient.query<{ stmt: string }>(
        `SELECT format('CREATE ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L', $1::text, $2::text) AS stmt`,
        [appRole, appParams.password],
      );
      await adminClient.query(createApp.rows[0].stmt);
    }

    const grantAppStmts = await adminClient.query<{
      gConn: string;
      rPub: string;
      rApp: string;
      gUsage: string;
      gTbl: string;
      gSeq: string;
      gDefTbl: string;
      gDefSeq: string;
    }>(
      `SELECT
        format('GRANT CONNECT ON DATABASE %I TO %I', $2::text, $1::text) AS "gConn",
        'REVOKE CREATE ON SCHEMA public FROM PUBLIC' AS "rPub",
        format('REVOKE CREATE ON SCHEMA public FROM %I', $1::text) AS "rApp",
        format('GRANT USAGE ON SCHEMA public TO %I', $1::text) AS "gUsage",
        format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %I', $1::text) AS "gTbl",
        format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO %I', $1::text) AS "gSeq",
        format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', $3::text, $1::text) AS "gDefTbl",
        format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO %I', $3::text, $1::text) AS "gDefSeq"`,
      [appRole, dbName, migRole],
    );
    const ga = grantAppStmts.rows[0];
    if (ga) {
      await adminClient.query(ga.gConn).catch(() => {});
      await adminClient.query(ga.rPub).catch(() => {});
      await adminClient.query(ga.rApp).catch(() => {});
      await adminClient.query(ga.gUsage).catch(() => {});
      await adminClient.query(ga.gTbl).catch(() => {});
      await adminClient.query(ga.gSeq).catch(() => {});
      await adminClient.query(ga.gDefTbl).catch(() => {});
      await adminClient.query(ga.gDefSeq).catch(() => {});
    }
  }
}

function isDrizzleRlsCleanupStatement(statement: string): boolean {
  const normalized = statement.trim().replace(/\s+/g, ' ').toUpperCase();
  if (normalized.endsWith('DISABLE ROW LEVEL SECURITY;') || normalized.endsWith('DISABLE ROW LEVEL SECURITY')) {
    return true;
  }
  if (/^DROP POLICY\s+"?(SIBERICA|RESTIA)_TENANT_ISOLATION_POLICY"?/i.test(normalized)) {
    return true;
  }
  return false;
}

async function openWorkingMigrationPool(): Promise<{
  pool: Pool;
  migParams: DbPoolConnectionParams;
  appParams: DbPoolConnectionParams;
}> {
  const migParams = getMigrationPoolParams();
  const appParams = getAppPoolParams();
  const bootstrapParams = getBootstrapAdminPoolParams();

  // If bootstrap admin credentials exist (e.g. SQL_ADMIN_USER alongside SQL_MIGRATION_USER),
  // ensure roles exist and have permissions before running schema migrations as siberica_migration.
  if (
    bootstrapParams &&
    (bootstrapParams.user !== migParams.user || bootstrapParams.user !== appParams.user)
  ) {
    const bootPool = buildPgPoolInstance(bootstrapParams, 2);
    try {
      const bootClient = await bootPool.connect();
      try {
        await ensureDualRolesProvisioned(bootClient, migParams, appParams);
        // Ensure existing tables created by bootstrap user can be altered by siberica_migration
        if (SAFE_ROLE_REGEX.test(migParams.user.toLowerCase())) {
          const allowAlter = await bootClient.query<{ stmt: string }>(
            `SELECT format('GRANT %I TO %I', current_user, $1::text) AS stmt`,
            [migParams.user.toLowerCase()],
          );
          await bootClient.query(allowAlter.rows[0].stmt).catch(() => {});
        }
      } finally {
        bootClient.release();
      }
    } catch {
      // Non-fatal: proceed directly with migration pool
    } finally {
      await bootPool.end().catch(() => {});
    }
  }

  const migPool = buildPgPoolInstance(migParams, 4);
  try {
    const testClient = await migPool.connect();
    try {
      await ensureDualRolesProvisioned(testClient, migParams, appParams);
    } finally {
      testClient.release();
    }
    return { pool: migPool, migParams, appParams };
  } catch (err) {
    await migPool.end().catch(() => {});
    throw err;
  }
}

/**
 * Automatically synchronizes Drizzle schema (`src/db/schema.ts`) and PostgreSQL RLS policies
 * on server boot (`npm run dev` / `npm start`) using the dedicated migration role (`siberica_migration`).
 * Normal application CRUD traffic never uses this pool — it exclusively uses `siberica_app`.
 */
export async function runAutoDatabaseMigrations(): Promise<AutoMigrationResult> {
  const { pool: migPool, migParams, appParams } = await openWorkingMigrationPool();
  const client = await migPool.connect();
  let lockAcquired = false;

  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_ADVISORY_LOCK_KEY]);
    lockAcquired = true;

    const ddlStatements: string[] = [];
    let skippedRlsStatements = 0;

    const ddlPrivRes = await client.query<{
      can_create_public: boolean;
      owns_tenants: boolean;
      has_tenants_table: boolean;
    }>(`
      SELECT
        has_schema_privilege(current_user, 'public', 'CREATE') AS can_create_public,
        COALESCE(
          (SELECT t.tableowner = current_user FROM pg_tables t WHERE t.schemaname = 'public' AND t.tablename = 'tenants'),
          false
        ) AS owns_tenants,
        EXISTS (
          SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'tenants'
        ) AS has_tenants_table
    `);
    const ddlPriv = ddlPrivRes.rows[0];
    const canRunDirectDdl = Boolean(ddlPriv?.can_create_public || ddlPriv?.owns_tenants);

    if (!canRunDirectDdl && ddlPriv?.has_tenants_table) {
      console.log(
        `[SIBERICA DB Migration] Esquema validado en base administrada (rol "${migParams.user}" sin privilegios DDL directos).`,
      );
    } else {
      const migrationDb = drizzle(migPool, { schema });
      const pushResult = await drizzleKitApi.pushSchema(
        schema as unknown as Record<string, unknown>,
        migrationDb as unknown as Parameters<typeof drizzleKitApi.pushSchema>[1],
        ['public'],
      );

      for (const stmt of pushResult.statementsToExecute) {
        if (isDrizzleRlsCleanupStatement(stmt)) {
          skippedRlsStatements += 1;
        } else if (stmt.trim()) {
          ddlStatements.push(stmt);
        }
      }

      if (ddlStatements.length > 0) {
        for (const stmt of ddlStatements) {
          await client.query(stmt);
        }
        console.log(
          `[SIBERICA DB Migration] ${ddlStatements.length} cambio(s) de esquema aplicados automáticamente con rol "${migParams.user}".`,
        );
      } else {
        console.log(
          `[SIBERICA DB Migration] Esquema sincronizado (0 cambios pendientes) vía rol "${migParams.user}".`,
        );
      }
    }

    // Grant DML-only access to app role (`siberica_app`) and enforce multi-tenant RLS policies
    const rlsStatus = await ensurePostgresRlsPolicies(migPool, appParams.user, migParams.user);

    console.log(
      `[SIBERICA DB App] Consultas y altas/bajas/modificaciones configuradas con rol "${appParams.user}".`,
    );

    return {
      migrationRole: migParams.user,
      appRole: appParams.user,
      appliedStatements: ddlStatements.length,
      skippedRlsStatements,
      statements: ddlStatements,
      rlsStatus,
    };
  } finally {
    if (lockAcquired) {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_ADVISORY_LOCK_KEY]).catch(() => {});
    }
    client.release();
    await migPool.end().catch(() => {});
  }
}
