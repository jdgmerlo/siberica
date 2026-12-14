import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { rlsTxStorage, type AppDb } from './rls.ts';
import * as schema from './schema.ts';

export type DbRolePurpose = 'app' | 'migration';
export type DbLocationMode = 'local' | 'remote_web';
export type DbSslMode = 'disable' | 'prefer' | 'require' | 'verify-full';

export interface DbPoolConnectionParams {
  purpose: DbRolePurpose;
  locationMode: DbLocationMode;
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  sslMode: DbSslMode;
  poolMax?: number;
  idleTimeoutMs?: number;
  connectionTimeoutMs?: number;
  statementTimeoutMs?: number;
}

declare global {
  var _postgresAppPool: Pool | undefined;
  var _activeDbHolder: { db: AppDb } | undefined;
  var _appPoolParams: DbPoolConnectionParams | undefined;
}

function normalizeSslMode(raw: unknown, fallback: DbSslMode = 'disable'): DbSslMode {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'disable' || val === 'prefer' || val === 'require' || val === 'verify-full') {
    return val;
  }
  return fallback;
}

function normalizeLocationMode(raw: unknown, host: string): DbLocationMode {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'remote_web') return 'remote_web';
  if (val === 'local') return 'local';
  const cleanHost = host.trim().toLowerCase();
  if (
    cleanHost &&
    cleanHost !== '127.0.0.1' &&
    cleanHost !== 'localhost' &&
    cleanHost !== '::1' &&
    !cleanHost.startsWith('/')
  ) {
    return 'remote_web';
  }
  return 'local';
}

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function parsePostgresConnectionUri(
  uri: string,
  purpose: DbRolePurpose = 'app',
): DbPoolConnectionParams {
  const trimmed = String(uri || '').trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Cadena de conexión PostgreSQL inválida para rol ${purpose}.`);
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('La cadena de conexión debe iniciar con postgresql:// o postgres://.');
  }

  const queryHost = parsed.searchParams.get('host');
  const host = decodeURIComponent(queryHost || parsed.hostname || '127.0.0.1');
  const port = parsed.port ? clampInt(parsed.port, 5432, 1, 65535) : 5432;
  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, '')) || 'siberica';
  const user = decodeURIComponent(parsed.username || '') || (purpose === 'migration' ? 'siberica_migration' : 'siberica_app');
  const password = decodeURIComponent(parsed.password || '');
  const sslParam = parsed.searchParams.get('sslmode') || parsed.searchParams.get('ssl');
  const sslMode =
    sslParam === 'true'
      ? 'require'
      : sslParam === 'false'
        ? 'disable'
        : normalizeSslMode(sslParam, normalizeSslMode(process.env.SQL_SSL_MODE, 'disable'));

  return {
    purpose,
    locationMode: normalizeLocationMode(process.env.SQL_LOCATION_MODE, host),
    host,
    port,
    database,
    user,
    password,
    sslMode,
    poolMax: purpose === 'migration' ? 4 : clampInt(process.env.SQL_POOL_MAX, 40, 5, 200),
    idleTimeoutMs: 30_000,
    connectionTimeoutMs: 10_000,
    statementTimeoutMs: purpose === 'migration' ? 120_000 : 20_000,
  };
}

export function buildPostgresConnectionUri(
  params: Pick<DbPoolConnectionParams, 'user' | 'password' | 'host' | 'port' | 'database' | 'sslMode'>,
  maskPassword = true,
): string {
  const encodedUser = encodeURIComponent(params.user);
  const auth = params.password
    ? `${encodedUser}:${maskPassword ? '********' : encodeURIComponent(params.password)}`
    : encodedUser;
  const isSocket = params.host.startsWith('/');
  if (isSocket) {
    return `postgresql://${auth}@localhost/${encodeURIComponent(params.database)}?host=${encodeURIComponent(params.host)}&sslmode=${params.sslMode}`;
  }
  return `postgresql://${auth}@${params.host}:${params.port}/${encodeURIComponent(params.database)}?sslmode=${params.sslMode}`;
}

/**
 * Operational App Pool params (role: `siberica_app`).
 * Used exclusively for CRUD operations: SELECT, INSERT, UPDATE, DELETE & tenant RLS queries.
 */
export function getAppPoolParams(): DbPoolConnectionParams {
  const explicitAppUrl = String(
    process.env.DATABASE_URL_APP || process.env.APP_DATABASE_URL || '',
  ).trim();
  if (explicitAppUrl) {
    return parsePostgresConnectionUri(explicitAppUrl, 'app');
  }

  const hasDiscreteEnv = Boolean(
    process.env.SQL_HOST || process.env.SQL_APP_USER || process.env.SQL_USER || process.env.SQL_DB_NAME,
  );
  const genericUrl = String(process.env.DATABASE_URL || '').trim();
  if (!hasDiscreteEnv && genericUrl) {
    return parsePostgresConnectionUri(genericUrl, 'app');
  }

  const host = String(process.env.SQL_HOST || process.env.DB_HOST || '127.0.0.1').trim() || '127.0.0.1';
  const port = clampInt(process.env.SQL_PORT || process.env.DB_PORT, 5432, 1, 65535);
  const database = String(process.env.SQL_DB_NAME || process.env.DB_DATABASE || 'siberica').trim() || 'siberica';
  const user =
    String(process.env.SQL_APP_USER || process.env.SQL_USER || process.env.DB_USERNAME || 'siberica_app').trim() ||
    'siberica_app';
  const password = String(
    process.env.SQL_APP_PASSWORD ?? process.env.SQL_PASSWORD ?? process.env.DB_PASSWORD ?? '',
  );
  const locationMode = normalizeLocationMode(process.env.SQL_LOCATION_MODE, host);
  const sslMode = normalizeSslMode(process.env.SQL_SSL_MODE, locationMode === 'remote_web' ? 'prefer' : 'disable');

  return {
    purpose: 'app',
    locationMode,
    host,
    port,
    database,
    user,
    password,
    sslMode,
    poolMax: clampInt(process.env.SQL_POOL_MAX, 40, 5, 200),
    idleTimeoutMs: 30_000,
    connectionTimeoutMs: 10_000,
    statementTimeoutMs: 20_000,
  };
}

/**
 * Migration / DDL Pool params (role: `siberica_migration`).
 * Used exclusively for Drizzle schema migrations, ALTER/CREATE TABLE, RLS policies & role grants.
 */
export function getMigrationPoolParams(): DbPoolConnectionParams {
  const explicitMigUrl = String(
    process.env.DATABASE_URL_MIGRATION || process.env.MIGRATION_DATABASE_URL || '',
  ).trim();
  if (explicitMigUrl) {
    return parsePostgresConnectionUri(explicitMigUrl, 'migration');
  }

  const appBase = getAppPoolParams();
  const hasMigrationUser = Boolean(
    process.env.SQL_MIGRATION_USER || process.env.SQL_ADMIN_USER,
  );
  const genericUrl = String(process.env.DATABASE_URL || '').trim();
  if (!hasMigrationUser && !process.env.SQL_HOST && genericUrl) {
    return parsePostgresConnectionUri(genericUrl, 'migration');
  }

  const host =
    String(process.env.SQL_MIGRATION_HOST || process.env.SQL_ADMIN_HOST || appBase.host).trim() ||
    appBase.host;
  const port = clampInt(
    process.env.SQL_MIGRATION_PORT || process.env.SQL_ADMIN_PORT,
    appBase.port,
    1,
    65535,
  );
  const database =
    String(process.env.SQL_MIGRATION_DB_NAME || process.env.SQL_ADMIN_DB_NAME || appBase.database).trim() ||
    appBase.database;

  const explicitEnvAppUser = String(
    process.env.SQL_APP_USER || process.env.SQL_USER || process.env.DB_USERNAME || '',
  ).trim();
  const fallbackMigUser =
    explicitEnvAppUser && explicitEnvAppUser !== 'siberica_app'
      ? explicitEnvAppUser
      : 'siberica_migration';

  const user =
    String(
      process.env.SQL_MIGRATION_USER ||
        process.env.SQL_ADMIN_USER ||
        fallbackMigUser,
    ).trim() || fallbackMigUser;

  const password =
    process.env.SQL_MIGRATION_PASSWORD !== undefined && process.env.SQL_MIGRATION_PASSWORD !== ''
      ? String(process.env.SQL_MIGRATION_PASSWORD)
      : process.env.SQL_ADMIN_PASSWORD !== undefined && process.env.SQL_ADMIN_PASSWORD !== ''
        ? String(process.env.SQL_ADMIN_PASSWORD)
        : appBase.password;

  const locationMode = normalizeLocationMode(process.env.SQL_LOCATION_MODE, host);
  const sslMode = normalizeSslMode(process.env.SQL_SSL_MODE, appBase.sslMode);

  return {
    purpose: 'migration',
    locationMode,
    host,
    port,
    database,
    user,
    password,
    sslMode,
    poolMax: 4,
    idleTimeoutMs: 15_000,
    connectionTimeoutMs: 12_000,
    statementTimeoutMs: 120_000,
  };
}

/**
 * Optional bootstrap superuser/admin params if `SQL_ADMIN_USER` differs from `SQL_MIGRATION_USER`
 * (used when initializing `siberica_migration` and `siberica_app` roles on an existing server).
 */
export function getBootstrapAdminPoolParams(): DbPoolConnectionParams | null {
  const adminUser = String(process.env.SQL_ADMIN_USER || '').trim();
  const adminPassword = String(process.env.SQL_ADMIN_PASSWORD || '');
  if (!adminUser) return null;
  const mig = getMigrationPoolParams();
  return {
    ...mig,
    user: adminUser,
    password: adminPassword || mig.password,
  };
}

export function buildPgSslOption(
  sslMode: DbSslMode,
  locationMode: DbLocationMode,
): false | { rejectUnauthorized: boolean } {
  if (sslMode === 'disable') return false;
  if (sslMode === 'prefer') {
    return locationMode === 'remote_web' ? { rejectUnauthorized: false } : false;
  }
  if (sslMode === 'require') {
    return { rejectUnauthorized: false };
  }
  return { rejectUnauthorized: true };
}

export function buildPgPoolInstance(params: DbPoolConnectionParams, maxOverride?: number): Pool {
  const poolMax = maxOverride ?? clampInt(params.poolMax, params.purpose === 'migration' ? 4 : 40, 2, 200);
  const ssl = buildPgSslOption(params.sslMode, params.locationMode);
  const pool = new Pool({
    host: params.host,
    port: clampInt(params.port, 5432, 1, 65535),
    user: params.user,
    password: params.password,
    database: params.database,
    max: poolMax,
    idleTimeoutMillis: clampInt(params.idleTimeoutMs, 30_000, 5_000, 300_000),
    connectionTimeoutMillis: clampInt(params.connectionTimeoutMs, 10_000, 2_000, 60_000),
    statement_timeout: clampInt(params.statementTimeoutMs, params.purpose === 'migration' ? 120_000 : 20_000, 2_000, 300_000),
    allowExitOnIdle: false,
    ...(ssl ? { ssl } : {}),
  });

  pool.on('error', (err) => {
    console.error(`[SIBERICA DB:${params.purpose}] Unexpected error on idle SQL pool client:`, err);
  });

  return pool;
}

/**
 * Operational App Pool (`siberica_app`).
 * Strictly for normal queries, inserts, updates, and deletes.
 */
export const createPool = (): Pool => {
  if (!global._postgresAppPool) {
    const appParams = getAppPoolParams();
    global._appPoolParams = appParams;
    global._postgresAppPool = buildPgPoolInstance(appParams);
  }
  return global._postgresAppPool;
};

export const getAppPool = createPool;

/**
 * Dedicated Migration Pool (`siberica_migration`).
 * Used exclusively by automatic migrations, schema sync, and RLS setup.
 */
export const createMigrationPool = (): Pool => {
  const migParams = getMigrationPoolParams();
  return buildPgPoolInstance(migParams, 4);
};

export async function withMigrationPool<T>(
  fn: (pool: Pool, params: DbPoolConnectionParams) => Promise<T>,
): Promise<T> {
  const params = getMigrationPoolParams();
  const migPool = buildPgPoolInstance(params, 4);
  try {
    return await fn(migPool, params);
  } finally {
    await migPool.end().catch(() => {});
  }
}

export async function getDbPoolForOperation(purpose: DbRolePurpose): Promise<Pool> {
  if (purpose === 'migration') {
    return createMigrationPool();
  }
  return createPool();
}

export async function withDbForPurpose<T>(
  purpose: DbRolePurpose,
  fn: (pool: Pool, roleDb: AppDb, params: DbPoolConnectionParams) => Promise<T>,
): Promise<T> {
  if (purpose === 'migration') {
    return withMigrationPool(async (migPool, params) => {
      const migDb = drizzle(migPool, { schema });
      return fn(migPool, migDb, params);
    });
  }
  const appPool = createPool();
  const appParams = global._appPoolParams || getAppPoolParams();
  return fn(appPool, global._activeDbHolder!.db, appParams);
}

if (!global._activeDbHolder) {
  global._activeDbHolder = {
    db: drizzle(createPool(), { schema }),
  };
}

export const baseDb: AppDb = global._activeDbHolder.db;

export const db: AppDb = new Proxy({} as AppDb, {
  get(_target, prop) {
    const scoped = rlsTxStorage.getStore()?.db;
    const active = scoped || global._activeDbHolder!.db;
    const value = Reflect.get(active, prop, active);
    if (typeof value === 'function') {
      return value.bind(active);
    }
    return value;
  },
});

export async function switchAppPoolForRuntime(params: DbPoolConnectionParams): Promise<void> {
  const nextPool = buildPgPoolInstance({ ...params, purpose: 'app' });
  const client = await nextPool.connect();
  try {
    await client.query('SELECT 1');
  } finally {
    client.release();
  }
  const prevPool = global._postgresAppPool;
  global._postgresAppPool = nextPool;
  global._activeDbHolder!.db = drizzle(nextPool, { schema });
  global._appPoolParams = { ...params, purpose: 'app' };
  if (prevPool && prevPool !== nextPool) {
    setTimeout(() => {
      void prevPool.end().catch(() => {});
    }, 1000);
  }
}
