/**
 * Orchestrator: connects the agent, the TMS client, the database and the UIs.
 * Every step is recorded in the events table (the per-shipment timeline).
 */
import { randomUUID } from "node:crypto";
import { handleMessage, initialState, openerText, reminderTurn } from "../agent/agent";
import { istToday } from "../agent/dates";
import { maskForLog } from "../agent/mask";
import { t } from "../agent/templates";
import type { AgentEvent, AgentState, AgentTools, NdrContext, WriteAction } from "../agent/types";
import { TmsClient, type Ndr, type TmsCallLog } from "../tms/client";
import { decrypt, encrypt, tenantOf } from "./crypto";
import { getDb } from "./db";
import { makeClassifier } from "./llm";

export const TMS_BASE_URL = process.env.TMS_BASE_URL || "https://d2fx6o52qv8n2b.cloudfront.net";

export interface ConversationRow {
  id: string;
  tenant: string;
  awb: string;
  ndr_id: string;
  brand: string;
  reason_code: string;
  lang: string;
  phase: string;
  state: AgentState;
  ndr: NdrContext;
  tms_key_enc: string | null;
  source: string;
  version: number;
  write_version: number;
  outcome: string | null;
  agent_name: string | null;
  created_at: string;
  updated_at: string;
  last_customer_at: string | null;
  last_bot_at: string | null;
  resolved_at: string | null;
  customer_typing_at: string | null;
  agent_typing_until: string | null;
  ops_seen_at: string | null;
}

export interface MessageRow {
  id: number;
  conversation_id: string;
  sender: "customer" | "bot" | "agent" | "system";
  text: string;
  channel: string;
  created_at: string;
  delivered_at: string | null;
  seen_at: string | null;
}

const classifier = makeClassifier();

// ---------- per-conversation mutex (one turn at a time per conversation within an instance) ----------
const locks = new Map<string, Promise<unknown>>();
async function withLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(id) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((r) => (release = r));
  locks.set(id, prev.then(() => next));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(id) === next) locks.delete(id);
  }
}

// ---------- helpers ----------

function tmsFor(apiKey: string, conversationId?: string, tenant?: string, awb?: string) {
  return new TmsClient({
    baseUrl: TMS_BASE_URL,
    apiKey,
    onCall: (log: TmsCallLog) => {
      // Record retries, rate limits and failures in the timeline (successful first tries stay quiet).
      if (log.attempt > 1 || typeof log.status !== "number" || log.status >= 400 || log.replayed) {
        void addEvent(conversationId ?? null, tenant ?? null, awb ?? null, "TMS_CALL", {
          method: log.method,
          path: log.path.replace(/\?.*$/, ""),
          status: log.status,
          attempt: log.attempt,
          ms: log.ms,
          replayed: log.replayed || undefined,
        });
      }
    },
  });
}

export async function addEvent(conversationId: string | null, tenant: string | null, awb: string | null, type: string, detail: unknown = {}) {
  const db = await getDb();
  await db.query("INSERT INTO events (conversation_id, tenant, awb, type, detail) VALUES ($1,$2,$3,$4,$5)", [
    conversationId,
    tenant,
    awb,
    type,
    JSON.stringify(maskForLog(detail)),
  ]);
}

async function addMessage(conversationId: string, sender: MessageRow["sender"], text: string, channel = "chat") {
  const db = await getDb();
  const rows = await db.query<MessageRow>(
    "INSERT INTO messages (conversation_id, sender, text, channel) VALUES ($1,$2,$3,$4) RETURNING *",
    [conversationId, sender, text, channel],
  );
  return rows[0];
}

export async function getConversation(id: string): Promise<ConversationRow | null> {
  const db = await getDb();
  const rows = await db.query<ConversationRow>("SELECT * FROM conversations WHERE id=$1", [id]);
  return rows[0] ?? null;
}

async function saveState(conv: ConversationRow, state: AgentState, extra: Record<string, unknown> = {}) {
  const db = await getDb();
  const fields: Record<string, unknown> = {
    state: JSON.stringify(state),
    phase: state.phase,
    lang: state.lang,
    outcome: state.outcome?.kind ?? (state.phase === "opted_out" ? "opt_out" : state.phase === "closed" ? "closed" : null),
    updated_at: new Date().toISOString(),
    ...extra,
  };
  if (state.phase === "resolved" && !conv.resolved_at) fields.resolved_at = new Date().toISOString();
  const keys = Object.keys(fields);
  const sets = keys.map((k, i) => `${k}=$${i + 3}`).join(", ");
  const rows = await db.query(
    `UPDATE conversations SET ${sets}, version=version+1 WHERE id=$1 AND version=$2 RETURNING id`,
    [conv.id, conv.version, ...keys.map((k) => fields[k])],
  );
  if (!rows.length) throw new Error("CONCURRENT_UPDATE");
}

function ndrToContext(n: Ndr): NdrContext {
  return {
    ndr_id: n.ndr_id,
    awb: n.awb,
    brand: n.brand,
    reason_code: n.reason_code,
    courier_remark: n.courier_remark,
    payment_mode: n.payment_mode,
    cod_amount: n.cod_amount,
    customer: n.customer,
    address: n.address,
    items: n.items?.map((i) => ({ name: i.name, qty: i.qty })),
  };
}

function apiKeyOf(conv: ConversationRow): string | null {
  if (conv.tms_key_enc) return decrypt(conv.tms_key_enc);
  return process.env.TMS_API_KEY ?? null;
}

function toolsFor(conv: ConversationRow): AgentTools {
  const apiKey = apiKeyOf(conv);
  const tms = apiKey ? tmsFor(apiKey, conv.id, conv.tenant, conv.awb) : null;
  return {
    today: () => istToday(),
    checkPincode: async (pin) => {
      if (!tms) return { valid: /^\d{6}$/.test(pin), serviceable: true };
      return tms.checkPincode(pin);
    },
    write: async (action: WriteAction) => {
      if (!tms) return { ok: false, code: "NO_TMS_KEY", message: "No TMS key configured", retryable: false };
      const key = `${conv.ndr_id}:${action.kind}:v${action.kind === "opt_out" ? 1 : conv.write_version}`;
      const db = await getDb();
      await db.query(
        `INSERT INTO writes (idempotency_key, tenant, conversation_id, awb, kind, request, status)
         VALUES ($1,$2,$3,$4,$5,$6,'pending')
         ON CONFLICT (tenant, idempotency_key) DO UPDATE SET updated_at=now()`,
        [key, conv.tenant, conv.id, conv.awb, action.kind, JSON.stringify(maskForLog(action))],
      );
      await addEvent(conv.id, conv.tenant, conv.awb, "TMS_WRITE_SENT", { kind: action.kind, idempotency_key: key, ...summary(action) });
      const res = await tms.write(conv.awb, action, key);
      await db.query("UPDATE writes SET status=$3, response=$4, updated_at=now() WHERE tenant=$1 AND idempotency_key=$2", [
        conv.tenant,
        key,
        res.ok ? "done" : "failed",
        JSON.stringify(res.ok ? { replayed: res.replayed, verified: res.verified } : { code: res.code }),
      ]);
      await addEvent(conv.id, conv.tenant, conv.awb, res.ok ? "TMS_WRITE_OK" : "TMS_WRITE_FAILED", {
        kind: action.kind,
        idempotency_key: key,
        ...(res.ok ? { replayed: res.replayed, verified_by_readback: res.verified } : { code: res.code, message: res.message }),
      });
      if (res.ok && action.kind === "opt_out") {
        await db.query("INSERT INTO opt_outs (tenant, awb) VALUES ($1,$2) ON CONFLICT DO NOTHING", [conv.tenant, conv.awb]);
      }
      return res;
    },
    classify: classifier.enabled ? classifier.classify : undefined,
  };
}

function summary(a: WriteAction) {
  if (a.kind === "reattempt") return { date: a.date, slot: a.slot };
  if (a.kind === "address") return { pincode: a.pincode };
  return {};
}

async function recordAgentEvents(conv: ConversationRow, events: AgentEvent[]) {
  for (const e of events) {
    if (e.type.startsWith("TMS_")) continue;
    await addEvent(conv.id, conv.tenant, conv.awb, e.type, e.detail ?? {});
  }
}

// ---------- public API ----------

export async function isOptedOut(tenant: string, awb: string) {
  const db = await getDb();
  return (await db.query("SELECT 1 FROM opt_outs WHERE tenant=$1 AND awb=$2", [tenant, awb])).length > 0;
}

/** Start the conversation for an NDR: create it, send the opener. */
export async function startConversation(opts: { ndr: Ndr; apiKey: string; storeKey: boolean; source: string }) {
  const db = await getDb();
  const tenant = tenantOf(opts.apiKey);
  const ctx = ndrToContext(opts.ndr);
  const id = `c_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const state = initialState(ctx);
  const optedOut = await isOptedOut(tenant, ctx.awb);
  if (optedOut) state.phase = "opted_out";
  await db.query(
    `INSERT INTO conversations (id, tenant, awb, ndr_id, brand, reason_code, lang, phase, state, ndr, tms_key_enc, source)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [id, tenant, ctx.awb, ctx.ndr_id, ctx.brand, ctx.reason_code, state.lang, state.phase, JSON.stringify(state), JSON.stringify(ctx), opts.storeKey ? encrypt(opts.apiKey) : null, opts.source],
  );
  await addEvent(id, tenant, ctx.awb, "NDR_RECEIVED", { ndr_id: ctx.ndr_id, reason: ctx.reason_code, remark: opts.ndr.courier_remark, attempt_no: opts.ndr.attempt_no, source: opts.source });
  if (optedOut) {
    await addEvent(id, tenant, ctx.awb, "NOT_CONTACTED", { why: "customer previously opted out" });
    return { id, messages: [] as MessageRow[] };
  }
  const opener = openerText(ctx, state, istToday());
  const msg = await addMessage(id, "bot", opener);
  await db.query("UPDATE conversations SET last_bot_at=now() WHERE id=$1", [id]);
  await addEvent(id, tenant, ctx.awb, "CONTACTED", { lang: state.lang, channel: "chat" });
  return { id, messages: [msg] };
}

/** Start from an AWB (eval hook / demo): read the NDR from the TMS with the given key. */
export async function startFromAwb(awb: string, apiKey: string, source: string) {
  const tms = tmsFor(apiKey);
  const ndr = await tms.getNdrByAwb(awb);
  if (!ndr) throw Object.assign(new Error(`No NDR found for AWB ${awb}`), { status: 404 });
  return startConversation({ ndr, apiKey, storeKey: true, source });
}

/** Deliver one customer message; returns the replies once the agent has finished acting (incl. TMS write-back). */
export async function customerMessage(id: string, text: string, channel = "chat") {
  return withLock(id, async () => {
    const conv = await getConversation(id);
    if (!conv) throw Object.assign(new Error("conversation not found"), { status: 404 });
    const db = await getDb();
    const inMsg = await addMessage(id, "customer", text.slice(0, 2000), channel);
    await db.query("UPDATE conversations SET last_customer_at=now(), customer_typing_at=NULL, agent_typing_until=now() + interval '60 seconds' WHERE id=$1", [id]);
    await addEvent(id, conv.tenant, conv.awb, "CUSTOMER_REPLIED", { channel, chars: text.length });

    // The assistant reads the message straight away (blue ticks); in human mode ops "sees" it when they open the chat.
    if (conv.phase !== "human") await db.query("UPDATE messages SET delivered_at=now(), seen_at=now() WHERE id=$1", [inMsg.id]);
    else await db.query("UPDATE messages SET delivered_at=now() WHERE id=$1", [inMsg.id]);
    const result = await handleMessage(conv.ndr, conv.state, text, toolsFor(conv));
    await recordAgentEvents(conv, result.events);
    const out: MessageRow[] = [];
    for (const r of result.replies) out.push(await addMessage(id, "bot", r, channel));
    await saveState(conv, result.state, {
      agent_typing_until: null,
      ...(out.length ? { last_bot_at: new Date().toISOString() } : {}),
    });
    return { inbound: inMsg, messages: out, state: result.state };
  });
}

/** Reminder sweep: one reminder after REMINDER_AFTER_MIN of silence, hand to ops after HANDOFF_AFTER_MIN more. */
export async function runReminderSweep() {
  const db = await getDb();
  const remindAfter = Number(process.env.REMINDER_AFTER_MIN ?? 30);
  const handoffAfter = Number(process.env.HANDOFF_AFTER_MIN ?? 60);
  const rows = await db.query<ConversationRow>(
    `SELECT * FROM conversations
     WHERE phase IN ('awaiting_reply','collecting','confirming')
       AND (last_customer_at IS NULL OR last_customer_at < last_bot_at)
       AND last_bot_at < now() - ($1 || ' minutes')::interval
     ORDER BY last_bot_at ASC LIMIT 100`,
    [String(Math.min(remindAfter, handoffAfter))],
  );
  let reminded = 0;
  let handedOff = 0;
  for (const conv of rows) {
    const minutesQuiet = (Date.now() - Date.parse(conv.last_bot_at!)) / 60000;
    if (conv.state.reminders === 0 && minutesQuiet < remindAfter) continue;
    if (conv.state.reminders >= 1 && minutesQuiet < handoffAfter) continue;
    await withLock(conv.id, async () => {
      const fresh = await getConversation(conv.id);
      if (!fresh) return;
      const r = reminderTurn(fresh.ndr, fresh.state, istToday());
      for (const m of r.replies) await addMessage(fresh.id, "bot", m);
      await recordAgentEvents(fresh, r.events);
      await saveState(fresh, r.state, r.replies.length ? { last_bot_at: new Date().toISOString() } : {});
      if (r.replies.length) reminded++;
      else if (r.state.phase === "handed_off") handedOff++;
    });
  }
  return { checked: rows.length, reminded, handedOff };
}

/** Poll the TMS NDR feed (the webhook drops events, so we always poll too). */
export async function pollNdrs(maxNew = Number(process.env.POLL_MAX_NEW ?? 25)) {
  const apiKey = process.env.TMS_API_KEY;
  if (!apiKey) return { error: "TMS_API_KEY not set" };
  const tenant = tenantOf(apiKey);
  const db = await getDb();
  const tms = tmsFor(apiKey);
  let seen = 0;
  let started = 0;
  for await (const ndr of tms.iterateNdrs("open")) {
    seen++;
    const exists = await db.query("SELECT 1 FROM conversations WHERE tenant=$1 AND ndr_id=$2", [tenant, ndr.ndr_id]);
    if (exists.length) continue;
    await startConversation({ ndr, apiKey, storeKey: false, source: "poll" });
    if (++started >= maxNew) break;
  }
  return { seen, started };
}

export async function ingestWebhook(ndr: Ndr) {
  const apiKey = process.env.TMS_API_KEY;
  if (!apiKey) return { error: "TMS_API_KEY not set" };
  const db = await getDb();
  const exists = await db.query("SELECT id FROM conversations WHERE tenant=$1 AND ndr_id=$2", [tenantOf(apiKey), ndr.ndr_id]);
  if (exists.length) return { duplicate: true, id: (exists[0] as { id: string }).id };
  return startConversation({ ndr, apiKey, storeKey: false, source: "webhook" });
}

// ---------- ops actions ----------

export async function takeover(id: string, agentName: string) {
  return withLock(id, async () => {
    const conv = await getConversation(id);
    if (!conv) throw Object.assign(new Error("not found"), { status: 404 });
    if (conv.phase === "opted_out") throw Object.assign(new Error("Customer opted out: messaging is blocked"), { status: 409 });
    const state = { ...conv.state, phase: "human" as const, prevPhase: conv.state.phase } as AgentState & { prevPhase: string };
    await addMessage(id, "system", t(state.lang, "human_joined", { agent: agentName }));
    await saveState(conv, state, { agent_name: agentName });
    await addEvent(id, conv.tenant, conv.awb, "HUMAN_TAKEOVER", { agent: agentName });
  });
}

export async function release(id: string) {
  return withLock(id, async () => {
    const conv = await getConversation(id);
    if (!conv) throw Object.assign(new Error("not found"), { status: 404 });
    const prev = (conv.state as AgentState & { prevPhase?: string }).prevPhase;
    const back = prev && !["human", "awaiting_reply"].includes(prev) ? prev : "collecting";
    const state = { ...conv.state, phase: back as AgentState["phase"] };
    await addMessage(id, "system", t(state.lang, "agent_left"));
    await saveState(conv, state, { agent_name: null });
    await addEvent(id, conv.tenant, conv.awb, "HUMAN_RELEASED", {});
  });
}

export async function opsSend(id: string, text: string) {
  const conv = await getConversation(id);
  if (!conv) throw Object.assign(new Error("not found"), { status: 404 });
  if (conv.phase === "opted_out") throw Object.assign(new Error("Customer opted out: messaging is blocked"), { status: 409 });
  if (conv.phase !== "human") throw Object.assign(new Error("Take over the conversation first"), { status: 409 });
  const msg = await addMessage(id, "agent", text.slice(0, 2000));
  const db = await getDb();
  await db.query("UPDATE conversations SET last_bot_at=now(), updated_at=now() WHERE id=$1", [id]);
  await addEvent(id, conv.tenant, conv.awb, "AGENT_MESSAGE", { agent: conv.agent_name });
  return msg;
}

/** Ops write-back from the console (e.g. after a phone call). Bumps the key version on purpose. */
export async function opsAction(id: string, action: WriteAction, agentName: string) {
  return withLock(id, async () => {
    const conv = await getConversation(id);
    if (!conv) throw Object.assign(new Error("not found"), { status: 404 });
    const db = await getDb();
    const alreadyWritten = conv.state.outcome?.kind === action.kind;
    const writeVersion = alreadyWritten ? conv.write_version + 1 : conv.write_version;
    if (writeVersion !== conv.write_version) await db.query("UPDATE conversations SET write_version=$2 WHERE id=$1", [id, writeVersion]);
    const fresh = (await getConversation(id))!;
    await addEvent(id, conv.tenant, conv.awb, "OPS_ACTION", { agent: agentName, kind: action.kind, override: alreadyWritten });
    const res = await toolsFor(fresh).write(action);
    if (res.ok) {
      const state: AgentState = {
        ...fresh.state,
        phase: action.kind === "opt_out" ? "opted_out" : fresh.state.phase === "human" ? "human" : "resolved",
        outcome: { kind: action.kind, ...(action.kind === "reattempt" ? { date: action.date, slot: action.slot } : {}) },
      };
      await saveState(fresh, state, state.phase === "human" ? { resolved_at: new Date().toISOString() } : {});
    }
    return res;
  });
}

// ---------- read receipts & typing ----------

export async function markDelivered(id: string, viewer: "customer" | "ops") {
  const db = await getDb();
  const senders = viewer === "customer" ? ["bot", "agent", "system"] : ["customer"];
  await db.query("UPDATE messages SET delivered_at=now() WHERE conversation_id=$1 AND delivered_at IS NULL AND sender = ANY($2)", [id, senders]);
}

export async function markSeen(id: string, viewer: "customer" | "ops", upTo: number) {
  const db = await getDb();
  const senders = viewer === "customer" ? ["bot", "agent", "system"] : ["customer"];
  await db.query(
    "UPDATE messages SET seen_at=now(), delivered_at=COALESCE(delivered_at, now()) WHERE conversation_id=$1 AND id<=$2 AND seen_at IS NULL AND sender = ANY($3)",
    [id, upTo, senders],
  );
  if (viewer === "ops") await db.query("UPDATE conversations SET ops_seen_at=now() WHERE id=$1", [id]);
}

export async function setCustomerTyping(id: string) {
  const db = await getDb();
  await db.query("UPDATE conversations SET customer_typing_at=now() WHERE id=$1", [id]);
}

export async function getMessages(id: string, after = 0) {
  const db = await getDb();
  return db.query<MessageRow>("SELECT * FROM messages WHERE conversation_id=$1 AND id>$2 ORDER BY id ASC", [id, after]);
}

export async function getEvents(id: string) {
  const db = await getDb();
  return db.query<{ id: number; type: string; detail: Record<string, unknown>; created_at: string }>(
    "SELECT id, type, detail, created_at FROM events WHERE conversation_id=$1 ORDER BY id ASC",
    [id],
  );
}

export async function getTmsShipment(conv: ConversationRow) {
  const key = apiKeyOf(conv);
  if (!key) return null;
  try {
    return await tmsFor(key).getShipment(conv.awb);
  } catch {
    return null;
  }
}

/** Ops console list + metrics. */
export async function listConversations(f: { phase?: string; reason?: string; lang?: string; brand?: string; q?: string; limit?: number }) {
  const db = await getDb();
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (cond: string, v: unknown) => {
    params.push(v);
    where.push(cond.replace("?", `$${params.length}`));
  };
  if (f.phase) add("c.phase = ?", f.phase);
  if (f.reason) add("c.reason_code = ?", f.reason);
  if (f.lang) add("c.lang = ?", f.lang);
  if (f.brand) add("c.brand = ?", f.brand);
  if (f.q) add("(c.awb ILIKE ? OR c.ndr_id ILIKE $" + params.length + ")", `%${f.q}%`);
  const sql = `
    SELECT c.id, c.awb, c.ndr_id, c.brand, c.reason_code, c.lang, c.phase, c.outcome, c.source, c.agent_name,
           c.created_at, c.updated_at, c.resolved_at, c.customer_typing_at, c.agent_typing_until,
           (SELECT text FROM messages m WHERE m.conversation_id=c.id ORDER BY id DESC LIMIT 1) AS last_text,
           (SELECT sender FROM messages m WHERE m.conversation_id=c.id ORDER BY id DESC LIMIT 1) AS last_sender,
           (SELECT count(*) FROM messages m WHERE m.conversation_id=c.id AND m.sender='customer' AND m.seen_at IS NULL)::int AS unread
    FROM conversations c ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY c.updated_at DESC LIMIT ${Math.min(500, f.limit ?? 200)}`;
  return db.query(sql, params);
}

export async function metrics() {
  const db = await getDb();
  const [m] = await db.query<Record<string, number | null>>(`
    SELECT
      count(*)::int AS total,
      count(*) FILTER (WHERE phase <> 'opted_out' OR last_bot_at IS NOT NULL)::int AS contacted,
      count(*) FILTER (WHERE last_customer_at IS NOT NULL)::int AS replied,
      count(*) FILTER (WHERE phase = 'resolved')::int AS resolved,
      count(*) FILTER (WHERE outcome IN ('reattempt','address','prepaid'))::int AS rescued,
      count(*) FILTER (WHERE outcome = 'rto')::int AS rto,
      count(*) FILTER (WHERE phase = 'opted_out')::int AS opted_out,
      count(*) FILTER (WHERE phase IN ('handed_off','human'))::int AS with_ops,
      count(*) FILTER (WHERE phase IN ('awaiting_reply','collecting','confirming'))::int AS active,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (resolved_at - created_at))) AS median_resolve_s
    FROM conversations`);
  const outcomes = await db.query<{ outcome: string; n: number }>("SELECT coalesce(outcome,'open') AS outcome, count(*)::int AS n FROM conversations GROUP BY 1");
  const bot = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM messages WHERE sender IN ('bot','agent')");
  const resolvedNonOpt = Number(m.resolved ?? 0);
  const rescued = Number(m.rescued ?? 0);
  const llm = classifier.stats();
  const msgCost = Number(process.env.MESSAGE_COST_INR ?? 0.115);
  const usdInr = Number(process.env.USD_INR ?? 85);
  const llmInr = ((llm.inputTokens * Number(process.env.LLM_USD_PER_M_INPUT ?? 0.3) + llm.outputTokens * Number(process.env.LLM_USD_PER_M_OUTPUT ?? 2.5)) / 1e6) * usdInr;
  const messagingInr = Number(bot[0]?.n ?? 0) * msgCost;
  return {
    ...m,
    rescued_pct: m.contacted ? rescued / Number(m.contacted) : 0,
    resolved_pct: m.contacted ? resolvedNonOpt / Number(m.contacted) : 0,
    outcomes,
    cost: {
      llm_calls_this_instance: llm.calls,
      llm_inr: llmInr,
      messaging_inr_est: messagingInr,
      per_rescue_inr: rescued ? (llmInr + messagingInr) / rescued : null,
      llm_provider: llm.provider ?? (classifier.enabled ? "configured" : "none (rules only)"),
    },
  };
}
