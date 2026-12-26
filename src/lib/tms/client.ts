/**
 * M2: TMS client.
 *  - per-API-key rate limiting (token bucket, 28/min to stay under the 30/min limit)
 *  - retries with exponential backoff + jitter on network errors, timeouts, 5xx and 429 (honours Retry-After)
 *  - pagination helper that follows next_page until null
 *  - idempotent writes: every write carries a stable Idempotency-Key; on a lost response we retry with
 *    the SAME key (the TMS replays), and if retries run out we read the shipment back to verify.
 */
import type { WriteAction, WriteResult } from "../agent/types";

export interface Ndr {
  ndr_id: string;
  awb: string;
  brand: string;
  reason_code: string;
  courier_remark?: string;
  attempt_no?: number;
  attempted_at?: string;
  payment_mode?: string;
  cod_amount?: number;
  customer: { name: string; phone?: string; preferred_language?: string | null };
  address: { line1: string; city: string; pincode: string; landmark?: string };
  items?: { sku?: string; name: string; qty: number }[];
  status?: string;
}

export interface Shipment {
  awb: string;
  brand: string;
  status: string;
  payment_mode: string;
  cod_amount?: number;
  address: { line1: string; city: string; pincode: string; landmark?: string };
  next_attempt: { date: string; slot: string } | null;
  opted_out: boolean;
  payment_link?: string | null;
  timeline: { at: string; event: string; detail?: string }[];
}

export interface TmsCallLog {
  method: string;
  path: string;
  status: number | "network" | "timeout";
  attempt: number;
  ms: number;
  idempotencyKey?: string;
  replayed?: boolean;
}

export interface TmsClientOptions {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  maxAttempts?: number;
  timeoutMs?: number;
  /** Give up retrying after this long (ms); keeps eval requests bounded. */
  deadlineMs?: number;
  perMinute?: number;
  onCall?: (log: TmsCallLog) => void;
  now?: () => number;
}

export class TmsError extends Error {
  constructor(
    public status: number | "network" | "timeout",
    public code: string,
    message: string,
    public retryable: boolean,
  ) {
    super(message);
  }
}

// ---------------- rate limiter (shared per API key within a process) ----------------

interface Bucket {
  tokens: number;
  updated: number;
  blockedUntil: number;
}
const buckets = new Map<string, Bucket>();

export async function takeToken(key: string, perMinute: number, sleep: (ms: number) => Promise<void>, now = () => Date.now()) {
  for (;;) {
    let b = buckets.get(key);
    const t = now();
    if (!b) {
      b = { tokens: perMinute, updated: t, blockedUntil: 0 };
      buckets.set(key, b);
    }
    const refill = ((t - b.updated) / 60000) * perMinute;
    b.tokens = Math.min(perMinute, b.tokens + refill);
    b.updated = t;
    if (t < b.blockedUntil) {
      await sleep(b.blockedUntil - t);
      continue;
    }
    if (b.tokens >= 1) {
      b.tokens -= 1;
      return;
    }
    await sleep(Math.ceil(((1 - b.tokens) / perMinute) * 60000));
  }
}

function blockKey(key: string, ms: number, now = Date.now()) {
  const b = buckets.get(key) ?? { tokens: 0, updated: now, blockedUntil: 0 };
  b.blockedUntil = Math.max(b.blockedUntil, now + ms);
  b.tokens = 0;
  buckets.set(key, b);
}

export function resetRateLimiter() {
  buckets.clear();
}

// ---------------- client ----------------

const WRITE_PATH: Record<WriteAction["kind"], string> = {
  reattempt: "reattempt",
  address: "address",
  prepaid: "payment-mode",
  rto: "rto",
  opt_out: "opt-out",
};

export class TmsClient {
  private o: Required<Omit<TmsClientOptions, "onCall">> & { onCall?: TmsClientOptions["onCall"] };

  constructor(opts: TmsClientOptions) {
    this.o = {
      fetchImpl: opts.fetchImpl ?? fetch,
      sleep: opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
      maxAttempts: opts.maxAttempts ?? 7,
      timeoutMs: opts.timeoutMs ?? 10000,
      deadlineMs: opts.deadlineMs ?? 120000,
      perMinute: opts.perMinute ?? 28,
      now: opts.now ?? (() => Date.now()),
      ...opts,
      baseUrl: opts.baseUrl.replace(/\/$/, ""),
    };
  }

  /** Low-level request with rate limiting and retries. Throws TmsError on final failure. */
  async request<T>(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<{ data: T; replayed: boolean }> {
    const start = Date.now();
    let lastErr: TmsError | null = null;
    for (let attempt = 1; attempt <= this.o.maxAttempts; attempt++) {
      if (Date.now() - start > this.o.deadlineMs) break;
      await takeToken(this.o.apiKey, this.o.perMinute, this.o.sleep, this.o.now);
      const t0 = Date.now();
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), this.o.timeoutMs);
      let res: Response;
      try {
        res = await this.o.fetchImpl(`${this.o.baseUrl}${path}`, {
          method,
          headers: {
            authorization: `Bearer ${this.o.apiKey}`,
            "content-type": "application/json",
            ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: ctl.signal,
        });
      } catch (e) {
        clearTimeout(timer);
        const timedOut = (e as Error).name === "AbortError";
        this.o.onCall?.({ method, path, status: timedOut ? "timeout" : "network", attempt, ms: Date.now() - t0, idempotencyKey });
        lastErr = new TmsError(timedOut ? "timeout" : "network", timedOut ? "TIMEOUT" : "NETWORK", (e as Error).message, true);
        await this.o.sleep(backoff(attempt));
        continue;
      }
      clearTimeout(timer);
      const replayed = res.headers.get("idempotent-replay") === "true";
      this.o.onCall?.({ method, path, status: res.status, attempt, ms: Date.now() - t0, idempotencyKey, replayed });

      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as T;
        return { data, replayed };
      }
      const payload = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
      const code = payload.error?.code ?? `HTTP_${res.status}`;
      const message = payload.error?.message ?? res.statusText;
      if (res.status === 429) {
        const ra = Number(res.headers.get("retry-after"));
        const wait = (Number.isFinite(ra) && ra > 0 ? ra * 1000 : backoff(attempt)) + Math.random() * 300;
        blockKey(this.o.apiKey, wait, this.o.now());
        lastErr = new TmsError(429, code, message, true);
        continue; // takeToken() waits out the block
      }
      if (res.status >= 500) {
        lastErr = new TmsError(res.status, code, message, true);
        await this.o.sleep(backoff(attempt));
        continue;
      }
      // 4xx: business/validation error, not retryable
      throw new TmsError(res.status, code, message, false);
    }
    throw lastErr ?? new TmsError("network", "GAVE_UP", "retries exhausted", true);
  }

  async listNdrs(params: { status?: "open" | "closed"; page?: number; perPage?: number; awb?: string } = {}) {
    const q = new URLSearchParams();
    if (params.status) q.set("status", params.status);
    q.set("page", String(params.page ?? 1));
    q.set("per_page", String(params.perPage ?? 50));
    if (params.awb) q.set("awb", params.awb);
    const { data } = await this.request<{ data: Ndr[]; page: number; next_page: number | null; total: number }>("GET", `/v1/ndr?${q}`);
    return data;
  }

  /** Follows pagination until next_page is null. */
  async *iterateNdrs(status: "open" | "closed" = "open", perPage = 50): AsyncGenerator<Ndr> {
    let page: number | null = 1;
    while (page) {
      const res = await this.listNdrs({ status, page, perPage });
      for (const n of res.data) yield n;
      page = res.next_page;
    }
  }

  async getNdrByAwb(awb: string): Promise<Ndr | null> {
    const res = await this.listNdrs({ awb, perPage: 1 });
    return res.data[0] ?? null;
  }

  async getShipment(awb: string): Promise<Shipment> {
    return (await this.request<Shipment>("GET", `/v1/shipments/${encodeURIComponent(awb)}`)).data;
  }

  async checkPincode(pincode: string): Promise<{ valid: boolean; serviceable: boolean }> {
    const { data } = await this.request<{ valid: boolean; serviceable: boolean }>("GET", `/v1/pincodes/${encodeURIComponent(pincode)}`);
    return { valid: !!data.valid, serviceable: !!data.serviceable };
  }

  /**
   * Idempotent write-back. The key must be stable for (NDR, action), e.g. "NDR123:reattempt:v1",
   * so a retry — by us, by a crashed request, or by a duplicate customer message — can never
   * create a second booking.
   */
  async write(awb: string, action: WriteAction, idempotencyKey: string): Promise<WriteResult> {
    const path = `/v1/shipments/${encodeURIComponent(awb)}/${WRITE_PATH[action.kind]}`;
    const body = writeBody(action);
    try {
      const { data, replayed } = await this.request<Record<string, unknown>>("POST", path, body, idempotencyKey);
      if (replayed && !matches(action, data as unknown as Partial<Shipment>)) {
        return { ok: false, code: "IDEMPOTENT_REPLAY_MISMATCH", message: "An earlier, different write exists under this key", retryable: false };
      }
      return { ok: true, data, replayed };
    } catch (e) {
      const err = e instanceof TmsError ? e : new TmsError("network", "UNKNOWN", String(e), true);
      if (!err.retryable) return { ok: false, code: err.code, message: err.message, retryable: false };
      // Retries exhausted on a retryable error: the write may have succeeded with the response lost.
      try {
        const ship = await this.getShipment(awb);
        if (matches(action, ship)) return { ok: true, data: ship as unknown as Record<string, unknown>, verified: true };
      } catch {
        /* fall through */
      }
      return { ok: false, code: err.code, message: err.message, retryable: true };
    }
  }
}

function writeBody(action: WriteAction): Record<string, unknown> {
  switch (action.kind) {
    case "reattempt":
      return { date: action.date, slot: action.slot, ...(action.note ? { note: action.note } : {}) };
    case "address":
      return { line1: action.line1, landmark: action.landmark, city: action.city, pincode: action.pincode };
    case "prepaid":
      return { mode: "prepaid" };
    case "rto":
      return { reason: action.reason };
    case "opt_out":
      return {};
  }
}

/** Does the shipment state reflect this write? Used to verify lost responses and replays. */
export function matches(action: WriteAction, s: Partial<Shipment>): boolean {
  switch (action.kind) {
    case "reattempt":
      return s.next_attempt?.date === action.date && s.next_attempt?.slot === action.slot;
    case "address":
      return s.address?.pincode === action.pincode && s.address?.line1 === action.line1;
    case "prepaid":
      return typeof s.payment_mode === "string" && s.payment_mode.toUpperCase().startsWith("PREPAID");
    case "rto":
      return s.status === "RTO_CONFIRMED";
    case "opt_out":
      return s.opted_out === true;
  }
}

function backoff(attempt: number) {
  return Math.min(8000, 400 * 2 ** (attempt - 1)) + Math.floor(Math.random() * 250);
}
