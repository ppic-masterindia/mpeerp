# MPEE ERP

React + Vite frontend with an Express API, Supabase PostgreSQL persistence, and a private Supabase Storage bucket.

## Local development

Requirements: Node.js 22.12 or newer.

1. Copy `.env.example` to `.env` and set the Supabase environment variables.
2. Run `npm ci`.
3. Run `npm run db:migrate`.
4. Run `npm run build`.
5. Run `npm start`.
6. Open `http://localhost:3000`.

The server creates and verifies the ERP database tables on startup when `DATABASE_URL` is available. `npm run db:migrate` applies the idempotent SQL migration, including `audit_logs`, BOM upload metadata, and the private Storage bucket. The server requires a PostgreSQL connection string with schema-owner privileges.

## Supabase configuration

Configure these values in `.env` locally and in Render's environment settings:

- `DATABASE_URL`: Supabase PostgreSQL connection string. Use the Supabase connection pooler when the deployment host needs IPv4 connectivity, and require SSL.
- `SUPABASE_URL`: Supabase project URL.
- `SUPABASE_ANON_KEY`: Supabase publishable/anon key.
- `SUPABASE_SERVICE_ROLE_KEY`: server-only key used to provision and access the private Storage bucket. Never prefix this with `VITE_` or expose it to the browser.
- `SUPABASE_STORAGE_BUCKET`: private bucket name; defaults to `erp-documents`.
- `INITIAL_ADMIN_SETUP_TOKEN`: temporary high-entropy token required to create the first administrator remotely.

The PostgreSQL application tables have row-level security enabled. The Express service connects using `DATABASE_URL`; database credentials and the service-role key must never be committed. When direct database DNS is IPv6-only, use the Supabase session pooler connection string with SSL.
If you change `SUPABASE_STORAGE_BUCKET`, update the bucket ID and name in `database/schema.sql` and `database/migration.sql`.

## Existing local data migration

Before switching an existing installation, configure `DATABASE_URL` in the local `.env`, ensure the target database is empty, then run:

```powershell
npm run db:migrate
npm run db:import-legacy -- --confirm
```

The importer reads `.erp-data/erp-state.json` once and copies users, password hashes, ERP state, and revision data into PostgreSQL. It refuses to overwrite a database that already contains ERP data. The file is intentionally not committed or uploaded by deployment; run the importer from the machine that has the private legacy snapshot. It does not delete the source file; keep that file private until the imported records are verified, then archive or remove it securely.

## Render deployment

1. Push this repository to GitHub and connect the `main` branch to a Render **Web Service** with auto-deploy enabled.
2. Use Node 22.12 or newer, build command `npm ci && npm run build`, start command `npm start`, and health check path `/api/health`.
3. Add `NODE_ENV=production`, the Supabase session-pooler `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET` in Render's environment settings. The application cannot create these secret values on Render; configure them in the Render dashboard.
4. Set `INITIAL_ADMIN_SETUP_TOKEN` to a random, single-use secret. Open the deployed site, create the first administrator, and enter this token in the setup form. Remove the token from Render after setup.
5. Confirm `/api/health` returns HTTP 200 with database and storage both connected. Check `/api/version` for the deployed commit and app revision.

Render's health check returns HTTP 503 when database tables or Storage credentials are unavailable. The Node process still starts so that configuration errors are visible through health checks and logs.

## Operations

- `GET /api/health`: database, required-table, and Storage readiness.
- `GET /api/test-supabase`: verifies the database and Supabase Storage connections without returning ERP records.
- `GET /api/version`: app version, Render commit, startup time, and ERP revision.
- `POST /api/bom-uploads`: archives authenticated `.xlsx` and `.xls` BOM files (up to 10 MB) in private Supabase Storage and records upload metadata and an audit event in PostgreSQL.
- User and ERP state changes are written to `audit_logs`.
- User sessions are stored as hashed tokens in PostgreSQL so they survive Render restarts.
- Set up Supabase automated backups and test restores before production use.
- BOM workbooks are parsed by the browser workflow, archived in private Supabase Storage, and their ERP records are saved to PostgreSQL. Generated spreadsheet exports remain browser downloads and are not server-side persistence.
