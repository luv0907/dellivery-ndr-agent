/**
 * In-memory imitation of the Dellivery TMS sandbox, with failure injection:
 * random 500s, 429s, and "lost responses" (the write is applied, then the response fails).
 */
export interface MockOptions {
  fail500Rate?: number;
  loseResponseRate?: number;
  rateLimitEvery?: number; // every Nth request returns 429
  seed?: number;
  today?: string;
}

export function createMockTms(opts: MockOptions = {}) {
  let seed = opts.seed ?? 42;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed / 2 ** 31;
  };
  const today = opts.today ?? "2026-12-28";
  const shipments = new Map<string, any>();
  const idem = new Map<string, any>();
  let count = 0;
  const stats = { requests: 0, fail500: 0, lost: 0, rateLimited: 0, writesApplied: 0 };

  const ndrs = Array.from({ length: 120 }, (_, i) => ({
    ndr_id: `NDR${i}`,
    awb: `AWB${i}`,
    brand: "boAt",
    reason_code: "CUSTOMER_NOT_REACHABLE",
    customer: { name: "A B", phone: "9999999999", preferred_language: "en" },
    address: { line1: "1, Road", city: "Pune", pincode: "411001" },
    items: [{ name: "Trimmer", qty: 1 }],
  }));
  for (const n of ndrs)
    shipments.set(n.awb, {
      awb: n.awb, brand: n.brand, status: "NDR", payment_mode: "COD", address: { ...n.address },
      next_attempt: null, opted_out: false, timeline: [{ at: "t0", event: "DELIVERY_FAILED", detail: n.reason_code }],
    });

  const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

  const fetchImpl = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    stats.requests++;
    count++;
    const u = new URL(String(url));
    const method = init?.method ?? "GET";
    const key = (init?.headers as Record<string, string>)?.["idempotency-key"];
    if (opts.rateLimitEvery && count % opts.rateLimitEvery === 0) {
      stats.rateLimited++;
      return json(429, { error: { code: "RATE_LIMITED" } }, { "retry-after": "1" });
    }
    if (opts.fail500Rate && rand() < opts.fail500Rate) {
      stats.fail500++;
      return json(500, { error: { code: "INTERNAL" } });
    }

    if (method === "GET" && u.pathname === "/v1/ndr") {
      const page = Number(u.searchParams.get("page") ?? 1);
      const per = Number(u.searchParams.get("per_page") ?? 50);
      const awb = u.searchParams.get("awb");
      const list = awb ? ndrs.filter((n) => n.awb === awb) : ndrs;
      const slice = list.slice((page - 1) * per, page * per);
      return json(200, { data: slice, page, per_page: per, total: list.length, next_page: page * per < list.length ? page + 1 : null });
    }
    const m = u.pathname.match(/^\/v1\/shipments\/([^/]+)(?:\/([a-z-]+))?$/);
    if (m) {
      const s = shipments.get(m[1]);
      if (!s) return json(404, { error: { code: "NOT_FOUND" } });
      if (method === "GET") return json(200, s);
      if (key && idem.has(key)) return json(200, idem.get(key), { "idempotent-replay": "true" });
      const body = JSON.parse(String(init?.body ?? "{}"));
      const action = m[2];
      if (s.opted_out && action !== "opt-out") return json(409, { error: { code: "OPTED_OUT" } });
      if (action === "reattempt") {
        if (new Date(`${body.date}T00:00:00Z`).getUTCDay() === 0) return json(422, { error: { code: "SUNDAY" } });
        if (body.date < today) return json(422, { error: { code: "BAD_DATE" } });
        s.status = "REATTEMPT_SCHEDULED";
        s.next_attempt = { date: body.date, slot: body.slot };
        s.timeline.push({ at: String(count), event: "REATTEMPT_SCHEDULED", detail: `${body.date} ${body.slot}` });
      } else if (action === "address") {
        if (!/^\d{6}$/.test(body.pincode)) return json(422, { error: { code: "BAD_PINCODE" } });
        s.address = { line1: body.line1, landmark: body.landmark, city: body.city, pincode: body.pincode };
        s.timeline.push({ at: String(count), event: "ADDRESS_UPDATED" });
      } else if (action === "payment-mode") {
        s.payment_mode = "PREPAID_PENDING";
        s.payment_link = `https://pay.example/${s.awb}`;
      } else if (action === "rto") {
        s.status = "RTO_CONFIRMED";
      } else if (action === "opt-out") {
        s.opted_out = true;
      }
      stats.writesApplied++;
      const out = { awb: s.awb, status: s.status, next_attempt: s.next_attempt, address: s.address, payment_mode: s.payment_mode, payment_link: s.payment_link ?? null, opted_out: s.opted_out };
      if (key) idem.set(key, out);
      if (opts.loseResponseRate && rand() < opts.loseResponseRate) {
        stats.lost++;
        return json(502, { error: { code: "BAD_GATEWAY" } }); // applied, but the caller never sees success
      }
      return json(200, out);
    }
    const pin = u.pathname.match(/^\/v1\/pincodes\/(\w+)$/);
    if (pin) {
      const valid = /^\d{6}$/.test(pin[1]);
      return json(200, { pincode: pin[1], valid, serviceable: valid && !pin[1].startsWith("999") });
    }
    return json(404, { error: { code: "NOT_FOUND" } });
  };

  return { fetchImpl: fetchImpl as typeof fetch, shipments, stats };
}
