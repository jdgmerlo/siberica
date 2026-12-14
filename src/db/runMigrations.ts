import 'dotenv/config';
import { runAutoDatabaseMigrations } from './migrations.ts';

async function main() {
  const result = await runAutoDatabaseMigrations();
  console.log(
    `[SIBERICA CLI Migration] OK — rol migración="${result.migrationRole}", rol app="${result.appRole}", cambios=${result.appliedStatements}, RLS=${result.rlsStatus.protectedTables} tablas.`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[SIBERICA CLI Migration] Error ejecutando migración:', err);
    process.exit(1);
  });
