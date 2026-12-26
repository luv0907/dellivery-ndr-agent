/**
 * Database access. Production: Neon Postgres (free tier) via DATABASE_URL.
 * Local dev / tests without DATABASE_URL: PGlite (Postgres compiled to WASM), so the
 * same SQL runs everywhere with no setup.
 */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  tenant TEXT NOT NULL,
  awb TEXT NOT NULL,
  ndr_id TEXT NOT NULL,
  brand TEXT,
  reason_code TEXT,
  lang TEXT,
  phase TEXT NOT NULL,
  state JSONB NOT NULL,
  ndr JSONB NOT NULL,
  tms_key_enc TEXT,
  source TEXT NOT NULL,
  version INT NOT NULL DEFAULT 0,
  write_version INT NOT NULL DEFAULT 1,
  outcome TEXT,
  agent_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_customer_at TIMESTAMPTZ,
  last_bot_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ,
  customer_typing_at TIMESTAMPTZ,
  agent_typing_until TIMESTAMPTZ,
  ops_seen_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS conversations_awb ON conversations (tenant, awb);
CREATE INDEX IF NOT EXISTS conversations_ndr ON conversations (tenant, ndr_id);
CREATE INDEX IF NOT EXISTS conversations_updated ON conversations (updated_at DESC);

CREATE TABLE IF NOT EXISTS messages (
  id BIGSERIAL PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  sender TEXT NOT NULL,          -- customer | bot | agent | system
  text TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'chat',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  delivered_at TIMESTAMPTZ,
  seen_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS messages_conv ON messages (conversation_id, id);

CREATE TABLE IF NOT EXISTS events (
  id BIGSERIAL PRIMARY KEY,
  conversation_id TEXT,
  tenant TEXT,
  awb TEXT,
  type TEXT NOT NULL,
  detail JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_conv ON events (conversation_id, id);

CREATE TABLE IF NOT EXISTS writes (
  idempotency_key TEXT NOT NULL,
  tenant TEXT NOT NULL,
  conversation_id TEXT,
  awb TEXT NOT NULL,
  kind TEXT NOT NULL,
  request JSONB,
  status TEXT NOT NULL,          -- pending | done | failed
  response JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant, idempotency_key)
);

CREATE TABLE IF NOT EXISTS opt_outs (
  tenant TEXT NOT NULL,
  awb TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant, awb)
);
`;

let dbPromise: Promise<Db> | null = null;

export function getDb(): Promise<Db> {
  if (!dbPromise) {
    dbPromise = connect().catch((e) => {
      dbPromise = null; // allow a retry on the next request
      throw e;
    });
  }
  return dbPromise;
}

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  let db: Db;
  if (url) {
    const { neon } = await import("@neondatabase/serverless");
    const sql = neon(url);
    db = { query: async (q, params = []) => (await sql.query(q, params)) as never };
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const dir = process.env.PGLITE_DIR ?? (process.env.NODE_ENV === "test" ? undefined : "./.data/pglite");
    if (dir) (await import("node:fs")).mkdirSync(dir, { recursive: true });
    const pg = dir ? new PGlite(dir) : new PGlite();
    db = { query: async (q, params = []) => (await pg.query(q, params)).rows as never };
  }
  for (const stmt of SCHEMA.split(";").map((s) => s.trim()).filter(Boolean)) await db.query(stmt);
  return db;
}
