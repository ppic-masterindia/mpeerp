CREATE TABLE IF NOT EXISTS public.erp_state (
  id text PRIMARY KEY CHECK (id = 'main'),
  revision bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.users (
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
);
CREATE UNIQUE INDEX IF NOT EXISTS users_employee_code_lower_idx
  ON public.users (lower(employee_code));

CREATE TABLE IF NOT EXISTS public.erp_sessions (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS erp_sessions_expires_at_idx
  ON public.erp_sessions (expires_at);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id text PRIMARY KEY,
  actor_user_id text REFERENCES public.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_created_at_idx
  ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_actor_user_id_idx
  ON public.audit_logs (actor_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.bom_uploads (
  id text PRIMARY KEY,
  uploaded_by text REFERENCES public.users(id) ON DELETE SET NULL,
  original_filename text NOT NULL,
  storage_path text NOT NULL UNIQUE,
  content_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  sha256 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bom_uploads_created_at_idx
  ON public.bom_uploads (created_at DESC);

CREATE TABLE IF NOT EXISTS public.materials (
  id text PRIMARY KEY,
  position integer NOT NULL,
  sku text NOT NULL DEFAULT '',
  name text NOT NULL DEFAULT '',
  data jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS materials_sku_idx ON public.materials (sku);

CREATE TABLE IF NOT EXISTS public.bom_items (
  id text PRIMARY KEY,
  position integer NOT NULL,
  fg_code text NOT NULL DEFAULT '',
  rm_code text NOT NULL DEFAULT '',
  data jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS public.purchase_orders (
  id text PRIMARY KEY,
  position integer NOT NULL,
  po_number text NOT NULL DEFAULT '',
  supplier text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT '',
  order_date date,
  data jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS purchase_orders_po_number_idx
  ON public.purchase_orders (po_number);

CREATE TABLE IF NOT EXISTS public.sales_orders (
  id text PRIMARY KEY,
  position integer NOT NULL,
  so_number text NOT NULL DEFAULT '',
  customer text NOT NULL DEFAULT '',
  order_date date,
  data jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS sales_orders_so_number_idx
  ON public.sales_orders (so_number);

CREATE TABLE IF NOT EXISTS public.production_orders (
  id text PRIMARY KEY,
  position integer NOT NULL,
  order_number text NOT NULL DEFAULT '',
  data jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS public.inventory_transactions (
  id text PRIMARY KEY,
  position integer NOT NULL,
  material_id text NOT NULL DEFAULT '',
  occurred_at timestamptz,
  data jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS inventory_transactions_material_id_idx
  ON public.inventory_transactions (material_id);

CREATE TABLE IF NOT EXISTS public.notifications (
  id text PRIMARY KEY,
  position integer NOT NULL,
  user_id text NOT NULL DEFAULT '',
  notification_type text NOT NULL DEFAULT '',
  occurred_at timestamptz,
  data jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS public.suppliers (
  id text PRIMARY KEY,
  position integer NOT NULL,
  name text NOT NULL DEFAULT '',
  data jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS public.customers (
  id text PRIMARY KEY,
  position integer NOT NULL,
  name text NOT NULL DEFAULT '',
  data jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS public.planned_orders (
  id text PRIMARY KEY,
  position integer NOT NULL,
  order_number text NOT NULL DEFAULT '',
  data jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS public.fg_confirmations (
  id text PRIMARY KEY,
  position integer NOT NULL,
  confirmation_number text NOT NULL DEFAULT '',
  data jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS public.settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.erp_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bom_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bom_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planned_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fg_confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;

INSERT INTO public.erp_state (id, revision)
VALUES ('main', 0)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public)
VALUES ('erp-documents', 'erp-documents', false)
ON CONFLICT (id) DO UPDATE SET public = false;
