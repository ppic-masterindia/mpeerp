import { Pool } from 'pg';

const TABLE_NAMES = [
  'erp_state',
  'users',
  'erp_sessions',
  'audit_logs',
  'bom_uploads',
  'materials',
  'bom_items',
  'purchase_orders',
  'sales_orders',
  'production_orders',
  'inventory_transactions',
  'notifications',
  'suppliers',
  'customers',
  'planned_orders',
  'fg_confirmations',
  'settings',
];

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS public.erp_state (
    id text PRIMARY KEY CHECK (id = 'main'),
    revision bigint NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS public.users (
    id text PRIMARY KEY,
    username text NOT NULL UNIQUE,
    name text NOT NULL,
    employee_code text NOT NULL,
    position text NOT NULL,
    role text NOT NULL,
    roles text[] NOT NULL DEFAULT '{}',
    department text NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    password_hash text NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS users_employee_code_lower_idx
    ON public.users (lower(employee_code))`,
  `CREATE TABLE IF NOT EXISTS public.erp_sessions (
    token_hash text PRIMARY KEY,
    user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS erp_sessions_expires_at_idx
    ON public.erp_sessions (expires_at)`,
  `CREATE TABLE IF NOT EXISTS public.audit_logs (
    id text PRIMARY KEY,
    actor_user_id text REFERENCES public.users(id) ON DELETE SET NULL,
    action text NOT NULL,
    resource_type text NOT NULL,
    resource_id text,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS audit_logs_created_at_idx
    ON public.audit_logs (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS audit_logs_actor_user_id_idx
    ON public.audit_logs (actor_user_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS public.bom_uploads (
    id text PRIMARY KEY,
    uploaded_by text REFERENCES public.users(id) ON DELETE SET NULL,
    original_filename text NOT NULL,
    storage_path text NOT NULL UNIQUE,
    content_type text NOT NULL,
    size_bytes bigint NOT NULL CHECK (size_bytes > 0),
    sha256 text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS bom_uploads_created_at_idx
    ON public.bom_uploads (created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS public.materials (
    id text PRIMARY KEY,
    position integer NOT NULL,
    sku text NOT NULL DEFAULT '',
    name text NOT NULL DEFAULT '',
    data jsonb NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS materials_sku_idx ON public.materials (sku)`,
  `CREATE TABLE IF NOT EXISTS public.bom_items (
    id text PRIMARY KEY,
    position integer NOT NULL,
    fg_code text NOT NULL DEFAULT '',
    rm_code text NOT NULL DEFAULT '',
    data jsonb NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS public.purchase_orders (
    id text PRIMARY KEY,
    position integer NOT NULL,
    po_number text NOT NULL DEFAULT '',
    supplier text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT '',
    order_date date,
    data jsonb NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS purchase_orders_po_number_idx
    ON public.purchase_orders (po_number)`,
  `CREATE TABLE IF NOT EXISTS public.sales_orders (
    id text PRIMARY KEY,
    position integer NOT NULL,
    so_number text NOT NULL DEFAULT '',
    customer text NOT NULL DEFAULT '',
    order_date date,
    data jsonb NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sales_orders_so_number_idx
    ON public.sales_orders (so_number)`,
  `CREATE TABLE IF NOT EXISTS public.production_orders (
    id text PRIMARY KEY,
    position integer NOT NULL,
    order_number text NOT NULL DEFAULT '',
    data jsonb NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS public.inventory_transactions (
    id text PRIMARY KEY,
    position integer NOT NULL,
    material_id text NOT NULL DEFAULT '',
    occurred_at timestamptz,
    data jsonb NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS inventory_transactions_material_id_idx
    ON public.inventory_transactions (material_id)`,
  `CREATE TABLE IF NOT EXISTS public.notifications (
    id text PRIMARY KEY,
    position integer NOT NULL,
    user_id text NOT NULL DEFAULT '',
    notification_type text NOT NULL DEFAULT '',
    occurred_at timestamptz,
    data jsonb NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS public.suppliers (
    id text PRIMARY KEY,
    position integer NOT NULL,
    name text NOT NULL DEFAULT '',
    data jsonb NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS public.customers (
    id text PRIMARY KEY,
    position integer NOT NULL,
    name text NOT NULL DEFAULT '',
    data jsonb NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS public.planned_orders (
    id text PRIMARY KEY,
    position integer NOT NULL,
    order_number text NOT NULL DEFAULT '',
    data jsonb NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS public.fg_confirmations (
    id text PRIMARY KEY,
    position integer NOT NULL,
    confirmation_number text NOT NULL DEFAULT '',
    data jsonb NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS public.settings (
    key text PRIMARY KEY,
    value jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
];

let pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      max: Number(process.env.PG_POOL_MAX) || 10,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
      application_name: 'mpee-erp',
    })
  : null;

pool?.on('error', (error) => {
  console.error(JSON.stringify({
    level: 'error',
    event: 'database.pool_error',
    message: error.message,
  }));
});

export class DatabaseUnavailableError extends Error {
  constructor(message = 'The ERP database is not configured or available.') {
    super(message);
    this.name = 'DatabaseUnavailableError';
    this.status = 503;
  }
}

function requirePool() {
  if (!pool) throw new DatabaseUnavailableError('DATABASE_URL is not configured.');
  return pool;
}

export async function query(text, values) {
  return requirePool().query(text, values);
}

export async function withTransaction(callback) {
  const client = await requirePool().connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      console.error(JSON.stringify({
        level: 'error',
        event: 'database.rollback_error',
        message: rollbackError.message,
      }));
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function verifyDatabaseSchema() {
  if (!pool) {
    return { connected: false, missingTables: TABLE_NAMES };
  }

  await pool.query('SELECT 1');
  const result = await pool.query(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_name = ANY($1::text[])`,
    [TABLE_NAMES]
  );
  const found = new Set(result.rows.map((row) => row.table_name));
  return {
    connected: true,
    missingTables: TABLE_NAMES.filter((name) => !found.has(name)),
  };
}

export async function initializeDatabase() {
  if (!pool) {
    return { connected: false, missingTables: TABLE_NAMES };
  }

  for (const statement of SCHEMA_STATEMENTS) {
    await pool.query(statement);
  }
  for (const tableName of TABLE_NAMES) {
    await pool.query(`ALTER TABLE public.${tableName} ENABLE ROW LEVEL SECURITY`);
  }
  await pool.query(
    `INSERT INTO public.erp_state (id, revision)
     VALUES ('main', 0)
     ON CONFLICT (id) DO NOTHING`
  );

  return verifyDatabaseSchema();
}

export async function closeDatabase() {
  if (!pool) return;
  const currentPool = pool;
  pool = null;
  await currentPool.end();
}
