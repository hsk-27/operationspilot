import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    // Allow offline `prisma validate` and `prisma generate` to run when no
    // DATABASE_URL is configured; migration commands still fail closed at runtime.
    url: process.env.DATABASE_URL ?? '',
  },
});
