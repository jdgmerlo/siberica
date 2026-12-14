-- SIBERICA - Script SQL idempotente para PostgreSQL local (pgAdmin / psql)
-- Actualiza una base existente o crea todas las tablas faltantes
-- Incluye: Login por correo/contraseña, Reset de Mesa sin borrar historial,
-- Llamados QR, Configuración Fiscal (AFIP/ARCA), Caja por Turno, Arqueo por Billetes,
-- Facturación Electrónica + Notas de Crédito y Cierres X / Z.

BEGIN;

CREATE TABLE IF NOT EXISTS tenants (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  city TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'ARS',
  plan TEXT NOT NULL DEFAULT 'Pro',
  status TEXT NOT NULL DEFAULT 'active',
  ai_tone TEXT NOT NULL DEFAULT 'Cordial, claro y preciso con los ingredientes y alérgenos registrados.',
  mercado_pago_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  mercado_pago_account TEXT NOT NULL DEFAULT '',
  mercado_pago_link TEXT NOT NULL DEFAULT '',
  transfer_alias TEXT NOT NULL DEFAULT '',
  transfer_cbu TEXT NOT NULL DEFAULT '',
  transfer_bank_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS mercado_pago_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS mercado_pago_account TEXT NOT NULL DEFAULT '';
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS mercado_pago_link TEXT NOT NULL DEFAULT '';
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS transfer_alias TEXT NOT NULL DEFAULT '';
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS transfer_cbu TEXT NOT NULL DEFAULT '';
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS transfer_bank_name TEXT NOT NULL DEFAULT '';
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS printer_config_json JSONB NOT NULL DEFAULT '{"kitchenEnabled":true,"kitchenMode":"browser","kitchenTcpHost":"","kitchenTcpPort":9100,"barEnabled":true,"barMode":"browser","barTcpHost":"","barTcpPort":9100,"paperWidthMm":80,"autoPrintOnAccept":false}'::jsonb;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS theme_palette_json JSONB NOT NULL DEFAULT '{"presetId":"siberica_navy","accentHex":"#0066E6","accentHoverHex":"#0052BD","sidebarHex":"#061B36","canvasHex":"#F3F6FA","surfaceHex":"#FFFFFF"}'::jsonb;

CREATE TABLE IF NOT EXISTS branches (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_open_now BOOLEAN NOT NULL DEFAULT FALSE,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  cuisine_tag TEXT NOT NULL DEFAULT 'Restaurante',
  discovery_bio TEXT NOT NULL DEFAULT '',
  cover_image_url TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

ALTER TABLE branches ADD COLUMN IF NOT EXISTS is_open_now BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE branches ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
ALTER TABLE branches ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
ALTER TABLE branches ADD COLUMN IF NOT EXISTS cuisine_tag TEXT NOT NULL DEFAULT 'Restaurante';
ALTER TABLE branches ADD COLUMN IF NOT EXISTS discovery_bio TEXT NOT NULL DEFAULT '';
ALTER TABLE branches ADD COLUMN IF NOT EXISTS cover_image_url TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS dining_rooms (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tables (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  dining_room_id INTEGER NOT NULL REFERENCES dining_rooms(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  seats INTEGER NOT NULL DEFAULT 4,
  qr_token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'available',
  session_started_at TIMESTAMP NOT NULL DEFAULT NOW()
);

ALTER TABLE tables ADD COLUMN IF NOT EXISTS merged_into_table_id INTEGER;
ALTER TABLE tables ADD COLUMN IF NOT EXISTS session_started_at TIMESTAMP NOT NULL DEFAULT NOW();
CREATE UNIQUE INDEX IF NOT EXISTS tables_tenant_code_idx ON tables (tenant_id, code);

CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_cents INTEGER NOT NULL,
  image_url TEXT NOT NULL DEFAULT '',
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  ingredients_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  allergens_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  variants_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  modifier_groups_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  prep_minutes INTEGER NOT NULL DEFAULT 15,
  station TEXT NOT NULL DEFAULT 'kitchen',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
ALTER TABLE products ADD COLUMN IF NOT EXISTS station TEXT NOT NULL DEFAULT 'kitchen';

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  password_salt TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_global_owner BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS password_salt TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_email_unique'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE tablename = 'users' AND indexdef LIKE '%UNIQUE%(email)%'
  ) THEN
    ALTER TABLE users ADD CONSTRAINT users_email_unique UNIQUE (email);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS memberships (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  email TEXT NOT NULL,
  user_uid TEXT REFERENCES users(uid) ON DELETE SET NULL,
  role TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS memberships_tenant_email_idx ON memberships (tenant_id, email);

CREATE TABLE IF NOT EXISTS qr_sessions (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  table_id INTEGER NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
  table_code TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMP NOT NULL,
  is_closed BOOLEAN NOT NULL DEFAULT FALSE,
  messages_json JSONB NOT NULL DEFAULT '[]'::jsonb
);

ALTER TABLE qr_sessions ADD COLUMN IF NOT EXISTS is_closed BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  table_id INTEGER NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
  table_code TEXT NOT NULL,
  qr_session_id TEXT NOT NULL REFERENCES qr_sessions(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Received',
  payment_status TEXT NOT NULL DEFAULT 'unpaid',
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_cents INTEGER NOT NULL,
  customer_notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'unpaid';
CREATE UNIQUE INDEX IF NOT EXISTS orders_tenant_idempotency_idx ON orders (tenant_id, idempotency_key);

CREATE TABLE IF NOT EXISTS table_requests (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  table_id INTEGER NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
  table_code TEXT NOT NULL,
  qr_session_id TEXT NOT NULL REFERENCES qr_sessions(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMP
);

CREATE TABLE IF NOT EXISTS fiscal_configs (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  legal_name TEXT NOT NULL DEFAULT '',
  cuit TEXT NOT NULL DEFAULT '',
  tax_condition TEXT NOT NULL DEFAULT 'Responsable Inscripto',
  point_of_sale TEXT NOT NULL DEFAULT '0001',
  emission_mode TEXT NOT NULL DEFAULT 'electronic_wsfe',
  iibb TEXT NOT NULL DEFAULT '',
  activity_start_date TEXT NOT NULL DEFAULT '',
  default_vat_rate INTEGER NOT NULL DEFAULT 21,
  allow_invoice_without_open_register BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
ALTER TABLE fiscal_configs ADD COLUMN IF NOT EXISTS allow_invoice_without_open_register BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS cash_registers (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  shift_name TEXT NOT NULL DEFAULT 'General',
  blind_drop BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'open',
  opened_by_email TEXT NOT NULL,
  closed_by_email TEXT,
  opening_amount_cents INTEGER NOT NULL DEFAULT 0,
  expected_cash_cents INTEGER NOT NULL DEFAULT 0,
  declared_cash_cents INTEGER,
  difference_cents INTEGER,
  card_total_cents INTEGER NOT NULL DEFAULT 0,
  digital_total_cents INTEGER NOT NULL DEFAULT 0,
  tips_total_cents INTEGER NOT NULL DEFAULT 0,
  discounts_total_cents INTEGER NOT NULL DEFAULT 0,
  denominations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  opened_at TIMESTAMP NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMP
);

ALTER TABLE cash_registers ADD COLUMN IF NOT EXISTS shift_name TEXT NOT NULL DEFAULT 'General';
ALTER TABLE cash_registers ADD COLUMN IF NOT EXISTS blind_drop BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE cash_registers ADD COLUMN IF NOT EXISTS card_total_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cash_registers ADD COLUMN IF NOT EXISTS digital_total_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cash_registers ADD COLUMN IF NOT EXISTS tips_total_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cash_registers ADD COLUMN IF NOT EXISTS discounts_total_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cash_registers ADD COLUMN IF NOT EXISTS denominations_json JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS cash_movements (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  register_id INTEGER NOT NULL REFERENCES cash_registers(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  category TEXT NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'cash',
  amount_cents INTEGER NOT NULL,
  description TEXT NOT NULL,
  order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  actor_email TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invoices (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  register_id INTEGER REFERENCES cash_registers(id) ON DELETE SET NULL,
  order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  related_invoice_id INTEGER,
  table_code TEXT NOT NULL DEFAULT 'Mostrador',
  point_of_sale TEXT NOT NULL DEFAULT '0001',
  invoice_type TEXT NOT NULL DEFAULT 'Ticket X',
  invoice_number TEXT NOT NULL,
  customer_name TEXT NOT NULL DEFAULT 'Consumidor Final',
  customer_tax_id TEXT NOT NULL DEFAULT '',
  customer_tax_condition TEXT NOT NULL DEFAULT 'Consumidor Final',
  payment_method TEXT NOT NULL DEFAULT 'cash',
  payments_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal_cents INTEGER NOT NULL,
  discount_cents INTEGER NOT NULL DEFAULT 0,
  net_amount_cents INTEGER NOT NULL DEFAULT 0,
  vat_rate INTEGER NOT NULL DEFAULT 21,
  vat_amount_cents INTEGER NOT NULL DEFAULT 0,
  tip_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL,
  cae TEXT NOT NULL DEFAULT '',
  cae_due_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'issued',
  payment_status TEXT NOT NULL DEFAULT 'paid',
  notes TEXT NOT NULL DEFAULT '',
  issued_by_email TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

ALTER TABLE invoices ADD COLUMN IF NOT EXISTS related_invoice_id INTEGER;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS point_of_sale TEXT NOT NULL DEFAULT '0001';
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS customer_tax_condition TEXT NOT NULL DEFAULT 'Consumidor Final';
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS payments_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS net_amount_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS vat_rate INTEGER NOT NULL DEFAULT 21;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS vat_amount_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS cae TEXT NOT NULL DEFAULT '';
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS cae_due_date TEXT NOT NULL DEFAULT '';
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'issued';

CREATE TABLE IF NOT EXISTS fiscal_closures (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  register_id INTEGER REFERENCES cash_registers(id) ON DELETE SET NULL,
  closure_type TEXT NOT NULL DEFAULT 'Z',
  z_number INTEGER NOT NULL,
  point_of_sale TEXT NOT NULL DEFAULT '0001',
  from_invoice_number TEXT NOT NULL DEFAULT '-',
  to_invoice_number TEXT NOT NULL DEFAULT '-',
  invoices_count INTEGER NOT NULL DEFAULT 0,
  credit_notes_count INTEGER NOT NULL DEFAULT 0,
  net_cents INTEGER NOT NULL DEFAULT 0,
  vat_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL DEFAULT 0,
  cash_cents INTEGER NOT NULL DEFAULT 0,
  card_cents INTEGER NOT NULL DEFAULT 0,
  digital_cents INTEGER NOT NULL DEFAULT 0,
  tips_cents INTEGER NOT NULL DEFAULT 0,
  issued_by_email TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reservations (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  table_id INTEGER NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
  table_code TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL DEFAULT '',
  party_size INTEGER NOT NULL DEFAULT 2,
  reserved_for TIMESTAMP NOT NULL,
  status TEXT NOT NULL DEFAULT 'confirmed',
  notes TEXT NOT NULL DEFAULT '',
  created_by_email TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL,
  actor_uid TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details TEXT NOT NULL,
  timestamp TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rag_knowledge_chunks (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  content_text TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  embedding_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS rag_chunks_tenant_entity_idx
  ON rag_knowledge_chunks (tenant_id, entity_type, entity_id);

CREATE TABLE IF NOT EXISTS error_reports (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL,
  tenant_name TEXT NOT NULL DEFAULT 'Plataforma Global',
  source_app TEXT NOT NULL DEFAULT 'portal',
  severity TEXT NOT NULL DEFAULT 'error',
  message TEXT NOT NULL,
  stack_trace TEXT NOT NULL DEFAULT '',
  url_path TEXT NOT NULL DEFAULT '/',
  reporter_email TEXT NOT NULL DEFAULT 'anonymous',
  user_notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMP
);

CREATE TABLE IF NOT EXISTS saas_settings (
  id SERIAL PRIMARY KEY,
  brand_name TEXT NOT NULL DEFAULT 'SIBERICA',
  support_email TEXT NOT NULL DEFAULT '',
  default_currency TEXT NOT NULL DEFAULT 'ARS',
  default_vat_rate INTEGER NOT NULL DEFAULT 21,
  default_prep_minutes INTEGER NOT NULL DEFAULT 15,
  qr_session_ttl_hours INTEGER NOT NULL DEFAULT 12,
  reservation_block_minutes INTEGER NOT NULL DEFAULT 90,
  max_order_items_per_submit INTEGER NOT NULL DEFAULT 30,
  maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
  maintenance_message TEXT NOT NULL DEFAULT 'Sistema en mantenimiento programado. Volvemos en instantes.',
  error_capture_console_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  audit_retention_days INTEGER NOT NULL DEFAULT 90,
  ai_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ai_mode TEXT NOT NULL DEFAULT 'online',
  online_chat_model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
  online_fallback_model TEXT NOT NULL DEFAULT 'gemini-3.1-flash-lite',
  online_embedding_model TEXT NOT NULL DEFAULT 'gemini-embedding-2',
  local_provider TEXT NOT NULL DEFAULT 'ollama',
  local_base_url TEXT NOT NULL DEFAULT 'http://127.0.0.1:11434',
  local_chat_model TEXT NOT NULL DEFAULT 'qwen3.5:9b',
  local_embedding_model TEXT NOT NULL DEFAULT 'qwen3.5:9b',
  local_request_timeout_ms INTEGER NOT NULL DEFAULT 180000,
  rag_top_k_qr INTEGER NOT NULL DEFAULT 6,
  rag_top_k_admin INTEGER NOT NULL DEFAULT 7,
  updated_by_email TEXT NOT NULL DEFAULT 'system',
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

ALTER TABLE saas_settings ALTER COLUMN local_request_timeout_ms SET DEFAULT 180000;
UPDATE saas_settings SET local_request_timeout_ms = 180000 WHERE local_request_timeout_ms <= 60000;
ALTER TABLE saas_settings ADD COLUMN IF NOT EXISTS smtp_host TEXT NOT NULL DEFAULT '';
ALTER TABLE saas_settings ADD COLUMN IF NOT EXISTS smtp_port INTEGER NOT NULL DEFAULT 587;
ALTER TABLE saas_settings ADD COLUMN IF NOT EXISTS smtp_secure BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE saas_settings ADD COLUMN IF NOT EXISTS smtp_user TEXT NOT NULL DEFAULT '';
ALTER TABLE saas_settings ADD COLUMN IF NOT EXISTS smtp_pass TEXT NOT NULL DEFAULT '';
ALTER TABLE saas_settings ADD COLUMN IF NOT EXISTS smtp_from_email TEXT NOT NULL DEFAULT '';
ALTER TABLE saas_settings ADD COLUMN IF NOT EXISTS smtp_reply_to TEXT NOT NULL DEFAULT '';
ALTER TABLE saas_settings ADD COLUMN IF NOT EXISTS whatsapp_phone_number_id TEXT NOT NULL DEFAULT '';
ALTER TABLE saas_settings ADD COLUMN IF NOT EXISTS whatsapp_access_token TEXT NOT NULL DEFAULT '';
ALTER TABLE saas_settings ADD COLUMN IF NOT EXISTS saas_mp_public_key TEXT NOT NULL DEFAULT '';
ALTER TABLE saas_settings ADD COLUMN IF NOT EXISTS saas_mp_access_token TEXT NOT NULL DEFAULT '';
ALTER TABLE saas_settings ADD COLUMN IF NOT EXISTS saas_mp_webhook_secret TEXT NOT NULL DEFAULT '';
ALTER TABLE saas_settings ADD COLUMN IF NOT EXISTS auto_billing_enabled BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS password_reset_codes (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  created_by_email TEXT NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  used_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS flash_offers (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  branch_id INTEGER REFERENCES branches(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  discount_type TEXT NOT NULL DEFAULT 'percent',
  discount_percent INTEGER NOT NULL DEFAULT 20,
  original_price_cents INTEGER NOT NULL DEFAULT 0,
  flash_price_cents INTEGER NOT NULL DEFAULT 0,
  total_units INTEGER,
  claimed_units INTEGER NOT NULL DEFAULT 0,
  channel TEXT NOT NULL DEFAULT 'all',
  starts_at TIMESTAMP NOT NULL DEFAULT NOW(),
  ends_at TIMESTAMP NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by_email TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS flash_offers_tenant_active_ends_idx ON flash_offers (tenant_id, is_active, ends_at);

COMMIT;
