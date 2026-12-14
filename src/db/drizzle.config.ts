import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';
import { buildPgSslOption, getMigrationPoolParams } from './index.ts';

dotenv.config();

const migrationParams = getMigrationPoolParams();
const sslOption = buildPgSslOption(migrationParams.sslMode, migrationParams.locationMode);

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: {
    host: migrationParams.host,
    port: migrationParams.port,
    user: migrationParams.user,
    password: migrationParams.password,
    database: migrationParams.database,
    ssl: sslOption,
  },
  verbose: true,
});
