"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Ticks, TypingBubble, timeOf } from "../components/Ticks";

/* ---------- types ---------- */
interface Row {
  id: string;
  awb: string;
  ndr_id: string;
  brand: string;
  reason_code: string;
  lang: string;
  phase: string;
  outcome: string | null;
  source: string;
  agent_name: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  customer_typing_at: string | null;
  agent_typing_until: string | null;
  last_text: string | null;
  last_sender: string | null;
  unread: number;
}
interface Metrics {
  total: number;
  contacted: number;
  replied: number;
  resolved: number;
  rescued: number;
  rto: number;
  opted_out: number;
  with_ops: number;
  active: number;
  median_resolve_s: number | null;
  rescued_pct: number;
  resolved_pct: number;
  cost: { per_rescue_inr: number | null; llm_provider: string; messaging_inr_est: number; llm_inr: number };
}
interface Msg {
  id: number;
  sender: string;
  text: string;
  channel: string;
  created_at: string;
  delivered_at: string | null;
  seen_at: string | null;
}
interface Ev {
  id: number;
  type: string;
  detail: Record<string, unknown>;
  created_at: string;
}
interface Detail {
  conversation: Row & { ndr: { customer: { name: string; phone?: string }; address: { line1: string; city: string; pincode: string }; cod_amount?: number; items?: { name: string }[]; courier_remark?: string }; state: { pending: unknown; outcome: unknown } };
  messages: Msg[];
  events: Ev[];
  shipment: { status: string; next_attempt: { date: string; slot: string } | null; payment_mode: string; opted_out: boolean; address: { line1: string; pincode: string; landmark?: string }; timeline: { at: string; event: string; detail?: string }[] } | null;
  customerTyping: boolean;
  agentTyping: boolean;
}

const PHASES: Record<string, { label: string; cls: string }> = {
  awaiting_reply: { label: "Waiting for reply", cls: "bg-gray-100 text-gray-700" },
  collecting: { label: "In conversation", cls: "bg-blue-100 text-blue-800" },
  confirming: { label: "Confirming", cls: "bg-indigo-100 text-indigo-800" },
  resolved: { label: "Resolved", cls: "bg-emerald-100 text-emerald-800" },
  opted_out: { label: "Opted out", cls: "bg-zinc-200 text-zinc-700" },
  closed: { label: "Closed politely", cls: "bg-orange-100 text-orange-800" },
  handed_off: { label: "Needs ops", cls: "bg-red-100 text-red-800" },
  human: { label: "Human handling", cls: "bg-purple-100 text-purple-800" },
};
const REASONS = ["CUSTOMER_NOT_REACHABLE", "ADDRESS_ISSUE", "FUTURE_DELIVERY_REQUESTED", "CUSTOMER_REFUSED", "COD_NOT_READY"];
const LANGS: Record<string, string> = { en: "English", hi: "Hindi", hinglish: "Hinglish", ta: "Tamil" };
const nice = (s: string) => s.toLowerCase().replace(/_/g, " ");

function maskPhone(p?: string) {
  return p ? p.replace(/^(\d{2})\d+(\d{2})$/, "$1••••••$2") : "";
}
function dur(s: number | null) {
  if (s == null) return "—";
  if (s < 60) return `${Math.round(s)}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  return `${(s / 3600).toFixed(1)}h`;
}

export default function Console() {
  const [rows, setRows] = useState<Row[]>([]);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [filters, setFilters] = useState({ phase: "", reason: "", lang: "", q: "" });
  const [selected, setSelected] = useState<string | null>(null);
  const [agent, setAgent] = useState("Priya");
  const [err, setErr] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
    try {
      const res = await fetch(`/api/console/conversations?${qs}`, { cache: "no-store" });
      if (res.status === 401) return setErr("Unauthorized");
      const data = await res.json();
      setRows(data.conversations ?? []);
      setMetrics(data.metrics ?? null);
      setErr(null);
    } catch {
      setErr("Connection problem, retrying…");
    }
  }, [filters]);

  useEffect(() => {
    loadList();
    const t = setInterval(loadList, 2500);
    return () => clearInterval(t);
  }, [loadList]);

  useEffect(() => {
    const saved = localStorage.getItem("ops-agent");
    if (saved) setAgent(saved);
  }, []);

  return (
    <div className="flex h-dvh flex-col bg-background">
      <header className="flex flex-wrap items-center gap-3 border-b bg-white px-4 py-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-wa font-bold text-white">D</div>
          <div>
            <div className="text-sm font-semibold leading-tight">Dellivery NDR desk</div>
            <div className="text-[11px] text-gray-500">Live · auto-refresh</div>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2 text-sm">
          <label className="text-gray-500" htmlFor="agent">
            You are
          </label>
          <input
            id="agent"
            value={agent}
            onChange={(e) => {
              setAgent(e.target.value);
              localStorage.setItem("ops-agent", e.target.value);
            }}
            className="w-28 rounded border px-2 py-1"
          />
          <DemoLauncher onStarted={(id) => { setSelected(id); loadList(); }} />
          <Link href="/" className="rounded border px-2 py-1 text-gray-600 hover:bg-gray-50">Home</Link>
        </div>
      </header>

      {metrics && <MetricsBar m={metrics} />}
      {err && <div className="bg-red-50 px-4 py-1 text-xs text-red-700">{err}</div>}

      <div className="flex min-h-0 flex-1">
        {/* list */}
        <aside className={`${selected ? "hidden md:flex" : "flex"} w-full flex-col border-r bg-white md:w-72 md:shrink-0 lg:w-80`}>
          <div className="grid grid-cols-2 gap-1.5 border-b p-2 text-xs">
            <input placeholder="Search AWB / NDR id" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} className="col-span-2 rounded border px-2 py-1.5" />
            <select value={filters.phase} onChange={(e) => setFilters({ ...filters, phase: e.target.value })} className="rounded border px-1 py-1.5" aria-label="Status filter">
              <option value="">All statuses</option>
              {Object.entries(PHASES).map(([k, v]) => (
                <option key={k} value={k}>{v.label}</option>
              ))}
            </select>
            <select value={filters.reason} onChange={(e) => setFilters({ ...filters, reason: e.target.value })} className="rounded border px-1 py-1.5" aria-label="Reason filter">
              <option value="">All reasons</option>
              {REASONS.map((r) => (
                <option key={r} value={r}>{nice(r)}</option>
              ))}
            </select>
            <select value={filters.lang} onChange={(e) => setFilters({ ...filters, lang: e.target.value })} className="col-span-2 rounded border px-1 py-1.5" aria-label="Language filter">
              <option value="">All languages</option>
              {Object.entries(LANGS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
          <ul className="flex-1 overflow-y-auto">
            {rows.length === 0 && <li className="p-6 text-center text-sm text-gray-500">No conversations yet. Start a demo NDR or run the poller.</li>}
            {rows.map((r) => {
              const typing = r.customer_typing_at && Date.now() - Date.parse(r.customer_typing_at) < 6000;
              return (
                <li key={r.id}>
                  <button onClick={() => setSelected(r.id)} className={`w-full border-b px-3 py-2.5 text-left hover:bg-gray-50 ${selected === r.id ? "bg-emerald-50" : ""}`}>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-gray-700">{r.awb}</span>
                      <span className={`rounded px-1.5 py-0.5 text-[10px] ${PHASES[r.phase]?.cls}`}>{PHASES[r.phase]?.label ?? r.phase}</span>
                      {r.unread > 0 && r.phase === "human" && <span className="ml-auto rounded-full bg-wa px-1.5 text-[10px] text-white">{r.unread}</span>}
                      <span className="ml-auto text-[10px] text-gray-400">{timeOf(r.updated_at)}</span>
                    </div>
                    <div className="mt-0.5 flex gap-1.5 text-[11px] text-gray-500">
                      <span>{r.brand}</span>·<span>{nice(r.reason_code)}</span>·<span>{LANGS[r.lang] ?? r.lang}</span>
                      {r.outcome && <span className="ml-auto font-medium text-emerald-700">{nice(r.outcome)}</span>}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-gray-600">{typing ? <em className="text-wa">customer is typing…</em> : `${r.last_sender === "customer" ? "👤 " : "🤖 "}${r.last_text ?? ""}`}</div>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* detail */}
        <section className={`${selected ? "flex" : "hidden md:flex"} min-w-0 flex-1 flex-col`}>{selected ? <ConversationView id={selected} agent={agent} onChange={loadList} onBack={() => setSelected(null)} /> : <Empty />}</section>
      </div>
    </div>
  );
}

function Empty() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-gray-500">
      <div className="text-4xl">💬</div>
      <div>Select a conversation to see the chat, timeline and actions.</div>
    </div>
  );
}

function MetricsBar({ m }: { m: Metrics }) {
  const cards: [string, string, string?][] = [
    ["Contacted", String(m.contacted)],
    ["Replied", String(m.replied), m.contacted ? `${Math.round((m.replied / m.contacted) * 100)}%` : undefined],
    ["Resolved", String(m.resolved), `${Math.round(m.resolved_pct * 100)}%`],
    ["Rescued", String(m.rescued), `${Math.round(m.rescued_pct * 100)}% of contacted`],
    ["RTO confirmed", String(m.rto)],
    ["Needs ops", String(m.with_ops)],
    ["Opted out", String(m.opted_out)],
    ["Median time to resolve", dur(m.median_resolve_s)],
    ["₹ per rescue (est.)", m.cost.per_rescue_inr == null ? "—" : `₹${m.cost.per_rescue_inr.toFixed(2)}`, `LLM: ${m.cost.llm_provider}`],
  ];
  return (
    <div className="flex gap-2 overflow-x-auto border-b bg-white px-4 py-2">
      {cards.map(([k, v, sub]) => (
        <div key={k} className="min-w-[118px] rounded-lg border bg-gray-50 px-3 py-1.5">
          <div className="text-[10px] uppercase tracking-wide text-gray-500">{k}</div>
          <div className="text-lg font-semibold leading-tight">{v}</div>
          {sub && <div className="text-[10px] text-gray-500">{sub}</div>}
        </div>
      ))}
    </div>
  );
}

function DemoLauncher({ onStarted }: { onStarted: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(REASONS[0]);
  const [language, setLanguage] = useState("en");
  const [name, setName] = useState("Ravi Kumar");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const start = async () => {
    setBusy(true);
    setMsg("");
    const res = await fetch("/api/demo/start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason_code: reason, language, customer_name: name }) });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) return setMsg(data.error ?? "failed");
    setOpen(false);
    onStarted(data.conversation_id);
    window.open(`/chat/${data.conversation_id}`, "_blank");
  };
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} className="rounded bg-wa px-3 py-1 text-white hover:opacity-90">+ Test NDR</button>
      {open && (
        <div className="absolute right-0 z-10 mt-1 w-72 space-y-2 rounded-lg border bg-white p-3 text-sm shadow-lg">
          <div className="font-medium">Create a fresh NDR in the TMS sandbox</div>
          <select value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded border px-2 py-1">
            {REASONS.map((r) => <option key={r} value={r}>{nice(r)}</option>)}
          </select>
          <select value={language} onChange={(e) => setLanguage(e.target.value)} className="w-full rounded border px-2 py-1">
            {Object.entries(LANGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded border px-2 py-1" placeholder="Customer name" />
          <button disabled={busy} onClick={start} className="w-full rounded bg-wa py-1.5 text-white disabled:opacity-50">{busy ? "Creating…" : "Create & open customer chat"}</button>
          {msg && <div className="text-xs text-red-600">{msg}</div>}
        </div>
      )}
    </div>
  );
}

function ConversationView({ id, agent, onChange, onBack }: { id: string; agent: string; onChange: () => void; onBack: () => void }) {
  const [panelOpen, setPanelOpen] = useState(false);
  const [d, setD] = useState<Detail | null>(null);
  const [tab, setTab] = useState<"timeline" | "tms" | "details">("timeline");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [action, setAction] = useState({ date: "", slot: "morning" });
  const bottom = useRef<HTMLDivElement>(null);
  const seenSent = useRef(0);

  const load = useCallback(
    async (withTms = false) => {
      const res = await fetch(`/api/console/conversations/${id}${withTms ? "?tms=1" : ""}`, { cache: "no-store" });
      if (!res.ok) return;
      const data: Detail = await res.json();
      setD((prev) => (withTms || !prev ? data : { ...data, shipment: prev.shipment ?? data.shipment }));
    },
    [id],
  );

  useEffect(() => {
    setD(null);
    seenSent.current = 0;
    load(true);
    const t = setInterval(() => load(false), 1500);
    return () => clearInterval(t);
  }, [id, load]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [d?.messages.length]);

  // ops read receipts: when a human is handling, mark customer messages seen
  useEffect(() => {
    if (!d || d.conversation.phase !== "human") return;
    const unseen = d.messages.filter((m) => m.sender === "customer" && !m.seen_at).map((m) => m.id);
    const max = unseen.length ? Math.max(...unseen) : 0;
    if (max > seenSent.current) {
      seenSent.current = max;
      fetch(`/api/console/conversations/${id}/seen`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ upTo: max }) });
    }
  }, [d, id]);

  const op = async (name: string, body: Record<string, unknown> = {}) => {
    setBusy(true);
    setNotice(null);
    const res = await fetch(`/api/console/conversations/${id}/${name}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ agent, ...body }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok || data.ok === false) setNotice(data.error ?? data.message ?? data.code ?? "Action failed");
    else if (name === "action") setNotice("Written to TMS ✓");
    await load(name === "action");
    onChange();
  };

  const timeline = useMemo(() => {
    if (!d) return [];
    const items = [
      ...d.events.map((e) => ({ at: e.created_at, kind: "event" as const, type: e.type, detail: e.detail })),
      ...d.messages.map((m) => ({ at: m.created_at, kind: "message" as const, type: m.sender === "customer" ? "CUSTOMER_MESSAGE" : m.sender === "agent" ? "AGENT_MESSAGE_SENT" : m.sender === "system" ? "SYSTEM_NOTE" : "BOT_MESSAGE", detail: { text: m.text.slice(0, 80) + (m.text.length > 80 ? "…" : "") } })),
    ];
    return items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  }, [d]);

  if (!d) return <div className="p-6 text-sm text-gray-500">Loading…</div>;
  const c = d.conversation;
  const human = c.phase === "human";
  const opted = c.phase === "opted_out";

  return (
    <div className="relative flex h-full min-h-0">
      {/* chat */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b bg-white px-4 py-2">
          <button onClick={onBack} className="rounded border px-2 py-1 text-xs md:hidden" aria-label="Back to list">←</button>
          <div>
            <div className="text-sm font-semibold">
              {c.ndr.customer.name} <span className="font-normal text-gray-500">· {maskPhone(c.ndr.customer.phone)}</span>
            </div>
            <div className="text-xs text-gray-500">
              <span className="font-mono">{c.awb}</span> · {c.brand} · {nice(c.reason_code)} · {LANGS[c.lang] ?? c.lang}
            </div>
          </div>
          <span className={`rounded px-2 py-0.5 text-xs ${PHASES[c.phase]?.cls}`}>{PHASES[c.phase]?.label}</span>
          <div className="ml-auto flex gap-2">
            <button onClick={() => setPanelOpen(!panelOpen)} className="rounded border px-2 py-1 text-xs xl:hidden">{panelOpen ? "Hide panel" : "Timeline & actions"}</button>
            <a href={`/chat/${id}`} target="_blank" rel="noreferrer" className="rounded border px-2 py-1 text-xs hover:bg-gray-50">Customer view ↗</a>
            {human ? (
              <button disabled={busy} onClick={() => op("release")} className="rounded bg-gray-700 px-3 py-1 text-xs text-white">Hand back to assistant</button>
            ) : (
              <button disabled={busy || opted} onClick={() => op("takeover")} className="rounded bg-purple-600 px-3 py-1 text-xs text-white disabled:opacity-40" title={opted ? "Customer opted out" : ""}>
                Take over
              </button>
            )}
          </div>
        </div>
        <div className="wa-wallpaper flex-1 space-y-1.5 overflow-y-auto px-4 py-3">
          {d.messages.map((m) =>
            m.sender === "system" ? (
              <div key={m.id} className="mx-auto w-fit rounded bg-sky-50 px-2 py-0.5 text-xs text-sky-900">{m.text}</div>
            ) : (
              <div key={m.id} className={`flex ${m.sender === "customer" ? "justify-start" : "justify-end"}`}>
                <div className={`max-w-[75%] rounded-lg px-2.5 py-1.5 text-sm shadow-sm ${m.sender === "customer" ? "bg-white" : m.sender === "agent" ? "bg-purple-100" : "bg-wa-out"}`}>
                  <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                    {m.sender === "customer" ? "Customer" : m.sender === "agent" ? `Ops · ${c.agent_name ?? ""}` : "Assistant"} {m.channel === "voice" && "· 🎙️ voice"}
                  </div>
                  <div className="whitespace-pre-wrap break-words">{m.text}</div>
                  <div className="mt-0.5 flex items-center justify-end gap-1 text-[10px] text-gray-500">
                    {timeOf(m.created_at)}
                    {m.sender !== "customer" && <Ticks delivered={!!m.delivered_at} seen={!!m.seen_at} />}
                  </div>
                </div>
              </div>
            ),
          )}
          {d.customerTyping && <TypingBubble label="customer is typing…" />}
          {d.agentTyping && (
            <div className="flex justify-end text-xs text-gray-500">assistant is replying…</div>
          )}
          <div ref={bottom} />
        </div>
        <div className="border-t bg-white p-2">
          {notice && <div className="mb-1 text-xs text-purple-700">{notice}</div>}
          {opted ? (
            <div className="py-1 text-center text-xs text-gray-500">Customer opted out (STOP). Messaging is blocked by policy.</div>
          ) : human ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim()) op("send", { text }).then(() => setText(""));
              }}
              className="flex gap-2"
            >
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Reply to the customer as ${agent}…`} className="flex-1 rounded border px-3 py-2 text-sm" />
              <button disabled={busy || !text.trim()} className="rounded bg-purple-600 px-4 text-sm text-white disabled:opacity-40">Send</button>
            </form>
          ) : (
            <div className="py-1 text-center text-xs text-gray-500">The assistant is handling this chat. Take over to reply yourself.</div>
          )}
        </div>
      </div>

      {/* side panel */}
      <aside className={`${panelOpen ? "absolute inset-y-0 right-0 z-10 flex shadow-xl" : "hidden"} w-80 shrink-0 flex-col border-l bg-white xl:static xl:flex xl:shadow-none`}>
        <div className="flex border-b text-xs">
          {(["timeline", "tms", "details"] as const).map((t) => (
            <button key={t} onClick={() => { setTab(t); if (t === "tms") load(true); }} className={`flex-1 py-2 ${tab === t ? "border-b-2 border-wa font-semibold text-wa" : "text-gray-500"}`}>
              {t === "timeline" ? "Timeline" : t === "tms" ? "TMS state" : "Actions"}
            </button>
          ))}
        </div>
        <div className="flex-1 overflow-y-auto p-3 text-xs">
          {tab === "timeline" && (
            <ol className="relative space-y-2 border-l pl-3">
              {timeline.map((e, i) => (
                <li key={i}>
                  <span className={`absolute -left-1 mt-1 h-2 w-2 rounded-full ${e.type.includes("FAIL") || e.type === "TMS_CALL" ? "bg-red-400" : e.type.includes("WRITE_OK") || e.type === "WRITE_SUCCEEDED" ? "bg-emerald-500" : e.kind === "message" ? "bg-gray-300" : "bg-wa"}`} />
                  <div className="flex justify-between gap-2">
                    <span className="font-medium">{nice(e.type)}</span>
                    <span className="shrink-0 text-gray-400">{timeOf(e.at)}</span>
                  </div>
                  {e.detail && Object.keys(e.detail).length > 0 && <div className="break-words text-gray-500">{Object.entries(e.detail).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join(" · ")}</div>}
                </li>
              ))}
            </ol>
          )}
          {tab === "tms" && (
            <div className="space-y-2">
              <button onClick={() => load(true)} className="rounded border px-2 py-1">Refresh from TMS</button>
              {d.shipment ? (
                <>
                  <div className="rounded bg-gray-50 p-2">
                    <div>Status: <b>{d.shipment.status}</b></div>
                    <div>Next attempt: {d.shipment.next_attempt ? `${d.shipment.next_attempt.date} ${d.shipment.next_attempt.slot}` : "—"}</div>
                    <div>Payment: {d.shipment.payment_mode}</div>
                    <div>Opted out: {d.shipment.opted_out ? "yes" : "no"}</div>
                    <div>Pincode: {d.shipment.address?.pincode} {d.shipment.address?.landmark && `· near ${d.shipment.address.landmark}`}</div>
                  </div>
                  <ol className="space-y-1">
                    {d.shipment.timeline.map((t, i) => (
                      <li key={i} className="rounded border px-2 py-1">
                        <div className="font-medium">{nice(t.event)}</div>
                        <div className="text-gray-500">{t.detail} · {new Date(t.at).toLocaleString()}</div>
                      </li>
                    ))}
                  </ol>
                </>
              ) : (
                <div className="text-gray-500">TMS state unavailable (no key for this conversation or TMS busy).</div>
              )}
            </div>
          )}
          {tab === "details" && (
            <div className="space-y-3">
              <div className="rounded bg-gray-50 p-2">
                <div className="font-medium">Order</div>
                <div>{c.ndr.items?.[0]?.name} · ₹{c.ndr.cod_amount} COD</div>
                <div>Courier remark: {c.ndr.courier_remark}</div>
                <div>Address on file: {c.ndr.address.line1}, {c.ndr.address.city} {c.ndr.address.pincode}</div>
                <div>Source: {c.source}</div>
              </div>
              <div className="space-y-1.5 rounded border p-2">
                <div className="font-medium">Ops write-back</div>
                <p className="text-gray-500">For outcomes agreed on a phone call. Uses the same idempotent TMS client; changing an outcome the bot already wrote is logged as an override.</p>
                <div className="flex gap-1">
                  <input type="date" value={action.date} onChange={(e) => setAction({ ...action, date: e.target.value })} className="flex-1 rounded border px-1 py-1" />
                  <select value={action.slot} onChange={(e) => setAction({ ...action, slot: e.target.value })} className="rounded border px-1 py-1">
                    <option>morning</option>
                    <option>afternoon</option>
                    <option>evening</option>
                  </select>
                </div>
                <button disabled={busy || !action.date || opted} onClick={() => op("action", { action: { kind: "reattempt", date: action.date, slot: action.slot, note: `Ops: ${agent}` } })} className="w-full rounded bg-wa py-1 text-white disabled:opacity-40">Schedule re-attempt</button>
                <div className="flex gap-1">
                  <button disabled={busy || opted} onClick={() => op("action", { action: { kind: "prepaid" } })} className="flex-1 rounded border py-1 disabled:opacity-40">Switch to prepaid</button>
                  <button disabled={busy} onClick={() => confirm("Confirm return to origin (RTO)?") && op("action", { action: { kind: "rto", reason: `Ops: ${agent}` } })} className="flex-1 rounded border border-red-300 py-1 text-red-700">Confirm RTO</button>
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
