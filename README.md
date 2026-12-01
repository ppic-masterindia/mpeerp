# MPEE ERP

React + Vite frontend with an Express API, Supabase PostgreSQL persistence, and a private Supabase Storage bucket.

## Local development

Requirements: Node.js 22.12 or newer.

1. Copy `.env.example` to `.env` and set the Supabase environment variables.
2. Run `database/schema.sql` once in the Supabase SQL Editor to provision the private Storage bucket.
3. Run `npm ci`.
4. Run `npm run build`.
5. Run `npm start`.
6. Open `http://localhost:3000`.

The server creates the ERP database tables on startup when `DATABASE_URL` is available. The SQL in `database/schema.sql` is also provided for explicit provisioning and creates the private `erp-documents` bucket. The server requires a PostgreSQL connection string with schema-owner privileges.

## Supabase configuration

Configure these values in `.env` locally and in Render's environment settings:

- `DATABASE_URL`: Supabase PostgreSQL connection string. Use the Supabase connection pooler when the deployment host needs IPv4 connectivity, and require SSL.
- `SUPABASE_URL`: Supabase project URL.
- `SUPABASE_ANON_KEY`: Supabase publishable/anon key.
- `SUPABASE_SERVICE_ROLE_KEY`: server-only key used to check the private Storage bucket. Never prefix this with `VITE_` or expose it to the browser.
- `SUPABASE_STORAGE_BUCKET`: private bucket name; defaults to `erp-documents`.
- `INITIAL_ADMIN_SETUP_TOKEN`: temporary high-entropy token required to create the first administrator remotely.

The PostgreSQL application tables have row-level security enabled. The Express service connects using `DATABASE_URL`; database credentials and the service-role key must never be committed.
If you change `SUPABASE_STORAGE_BUCKET`, update the bucket ID and name in `database/schema.sql` before provisioning.

## Existing local data migration

Before switching an existing installation, configure `DATABASE_URL` in the local `.env`, ensure the target database is empty, then run:

```powershell
npm run db:import-legacy -- --confirm
```

The importer reads `.erp-data/erp-state.json` once and copies users, password hashes, ERP state, and revision data into PostgreSQL. It refuses to overwrite a database that already contains ERP data. It does not delete the source file; keep that file private until the imported records are verified, then archive or remove it securely.

## Render deployment

1. Run `database/schema.sql` once in the Supabase SQL Editor.
2. Push this repository to GitHub and create a Render **Web Service** from the repository.
3. Use the Node runtime, Node 22.12 or newer.
4. Set the build command to `npm ci && npm run build`.
5. Set the start command to `npm start`.
6. Set the health check path to `/api/health`.
7. Add `NODE_ENV=production`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET` in Render's environment settings.
8. Set `INITIAL_ADMIN_SETUP_TOKEN` to a random, single-use secret. Open the deployed site, create the first administrator, and enter this token in the setup form. Remove the token from Render after setup.
9. Confirm `/api/health` returns HTTP 200 with database and storage both connected. Check `/api/version` for the deployed commit and app revision.

Render's health check returns HTTP 503 when database tables or Storage credentials are unavailable. The Node process still starts so that configuration errors are visible through health checks and logs.

## Operations

- `GET /api/health`: database, required-table, and Storage readiness.
- `GET /api/test-supabase`: verifies the database and Supabase Storage connections without returning ERP records.
- `GET /api/version`: app version, Render commit, startup time, and ERP revision.
- User sessions are stored as hashed tokens in PostgreSQL so they survive Render restarts.
- Set up Supabase automated backups and test restores before production use.
- BOM and spreadsheet uploads are parsed by the existing browser workflow; the resulting ERP records are saved to PostgreSQL. Generated spreadsheet exports remain browser downloads and are not server-side persistence.
