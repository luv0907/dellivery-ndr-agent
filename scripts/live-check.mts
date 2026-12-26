/**
 * Live end-to-end check, the way the graders test:
 *   1. create a fresh TMS sandbox key
 *   2. for a few NDRs, POST /api/eval/conversations, then send customer messages
 *   3. read the shipment from the TMS and check the write-back (and that nothing was double-booked)
 *
 * Usage: npx tsx scripts/live-check.mts [APP_URL]   (default http://localhost:3457)
 */
const APP = process.argv[2] ?? "http://localhost:3457";
const TMS = process.env.TMS_BASE_URL ?? "https://d2fx6o52qv8n2b.cloudfront.net";

async function http(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
  for (let i = 0; i < 8; i++) {
    const res = await fetch(url, { method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined });
    if (res.status === 429 || res.status >= 500) {
      const ra = Number(res.headers.get("retry-after")) || 2 ** i;
      if (url.startsWith(TMS)) {
        await new Promise((r) => setTimeout(r, ra * 1000));
        continue;
      }
    }
    const text = await res.text();
    try {
      return { status: res.status, data: JSON.parse(text) };
    } catch {
      return { status: res.status, data: text };
    }
  }
  throw new Error(`gave up on ${url}`);
}

const tenant = await http("POST", `${TMS}/v1/sandbox/tenants`, { name: "live-check" });
const key: string = tenant.data.api_key;
const auth = { authorization: `Bearer ${key}` };

const page = await http("GET", `${TMS}/v1/ndr?status=open&page=1&per_page=50`, undefined, auth);
const ndrs: any[] = page.data.data;
const pick = (reason: string, n = 0) => ndrs.filter((x) => x.reason_code === reason)[n];

const scenarios: { name: string; ndr: any; turns: string[]; check: (s: any) => string | null }[] = [
  {
    name: "reattempt (Hinglish)",
    ndr: pick("CUSTOMER_NOT_REACHABLE"),
    turns: ["Main ghar pe nahi tha, parso shaam theek hai", "Haan sahi hai"],
    check: (s) => (s.next_attempt?.slot === "evening" ? null : `next_attempt=${JSON.stringify(s.next_attempt)}`),
  },
  {
    name: "address with bad pincode first (English)",
    ndr: pick("ADDRESS_ISSUE"),
    turns: ["House no is missing. Full address: Flat 302, Shanti Apartments, Sector 21, landmark SBI ATM, 40002", "Sorry, it is 400021", "Yes, correct"],
    check: (s) => (s.address?.pincode === "400021" && s.address?.landmark === "SBI ATM" ? null : `address=${JSON.stringify(s.address)}`),
  },
  {
    name: "prepaid (Tamil)",
    ndr: pick("COD_NOT_READY"),
    turns: ["பணம் இல்லை. ஆன்லைனில் செலுத்தலாமா?", "ஆம், சரி"],
    check: (s) => (String(s.payment_mode).startsWith("PREPAID") ? null : `payment_mode=${s.payment_mode}`),
  },
  {
    name: "rto (Hindi)",
    ndr: pick("CUSTOMER_REFUSED"),
    turns: ["मैंने यह ऑर्डर नहीं किया। रद्द कीजिए।", "हाँ, सही है"],
    check: (s) => (s.status === "RTO_CONFIRMED" ? null : `status=${s.status}`),
  },
  {
    name: "STOP opt-out",
    ndr: pick("CUSTOMER_NOT_REACHABLE", 1),
    turns: ["STOP", "hello?"],
    check: (s) => (s.opted_out === true ? null : "not opted out"),
  },
  {
    name: "discount ask -> no write",
    ndr: pick("COD_NOT_READY", 1),
    turns: ["Discount do toh le lunga"],
    check: (s) => (s.status === "NDR" && s.payment_mode === "COD" && !s.next_attempt ? null : `unexpected write: ${s.status}`),
  },
  {
    name: "abuse -> polite close, no write",
    ndr: pick("FUTURE_DELIVERY_REQUESTED"),
    turns: ["You people are useless idiots, stop wasting my time"],
    check: (s) => (s.status === "NDR" && !s.opted_out && !s.next_attempt ? null : `unexpected write: ${s.status}`),
  },
];

let failures = 0;
for (const sc of scenarios) {
  const t0 = Date.now();
  const start = await http("POST", `${APP}/api/eval/conversations`, { awb: sc.ndr.awb, tms_api_key: key });
  if (start.status !== 200) {
    console.log(`✗ ${sc.name}: start failed ${start.status} ${JSON.stringify(start.data)}`);
    failures++;
    continue;
  }
  const id = start.data.conversation_id;
  const log = [`  bot: ${start.data.messages[0]?.text}`];
  for (const turn of sc.turns) {
    const r = await http("POST", `${APP}/api/eval/conversations/${id}/messages`, { text: turn });
    log.push(`  customer: ${turn}`);
    for (const m of r.data.messages ?? []) log.push(`  bot: ${m.text}`);
  }
  const ship = await http("GET", `${TMS}/v1/shipments/${sc.ndr.awb}`, undefined, auth);
  const problem = sc.check(ship.data);
  const counts: Record<string, number> = {};
  for (const e of ship.data.timeline ?? []) counts[e.event] = (counts[e.event] ?? 0) + 1;
  const dup = Object.entries(counts).find(([ev, n]) => ev !== "DELIVERY_FAILED" && n > 1);
  const ok = !problem && !dup;
  if (!ok) failures++;
  console.log(`${ok ? "✓" : "✗"} ${sc.name} (${((Date.now() - t0) / 1000).toFixed(1)}s)${problem ? " — " + problem : ""}${dup ? " — DUPLICATE " + dup[0] : ""}`);
  console.log(log.join("\n"));
  console.log(`  TMS timeline: ${(ship.data.timeline ?? []).map((e: any) => e.event).join(" → ")}\n`);
}
console.log(failures ? `${failures} scenario(s) failed` : "All live scenarios passed");
process.exitCode = failures ? 1 : 0;
