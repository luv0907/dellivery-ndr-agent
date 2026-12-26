/**
 * The conversation agent: a deterministic state machine.
 *   parse (rules) → [LLM fallback on masked text] → validate (dates, pincode, brand rules)
 *   → confirm with the customer → write back to the TMS → reply from fixed templates.
 */
import { addDays, checkDate, formatDate, MAX_DAYS_AHEAD, nextWeekday, SLOT_LABEL } from "./dates";
import { brandConfig } from "./brands";
import { mask, maskAddressText } from "./mask";
import { looksLikeLine1, parse, type Parsed } from "./parser";
import { t } from "./templates";
import type {
  AgentEvent,
  AgentState,
  AgentTools,
  BrandConfig,
  Lang,
  NdrContext,
  PendingOutcome,
  TurnResult,
  WriteAction,
} from "./types";

export function langFromPreference(pref: string | null | undefined): Lang {
  if (pref === "hi" || pref === "ta" || pref === "en" || pref === "hinglish") return pref;
  return "en";
}

export function initialState(ndr: NdrContext): AgentState {
  const brand = brandConfig(ndr.brand);
  let lang = langFromPreference(ndr.customer.preferred_language);
  if (!brand.languages.includes(lang)) lang = "en";
  return { phase: "awaiting_reply", lang, pending: null, reminders: 0, redirects: 0, outcome: null, awaiting: null };
}

function firstName(ndr: NdrContext): string {
  return (ndr.customer.name || "").split(/\s+/)[0] || "there";
}

function baseVars(ndr: NdrContext, state: AgentState, today: string, brand: BrandConfig) {
  return {
    name: firstName(ndr),
    brand: ndr.brand,
    item: ndr.items?.[0]?.name ?? "parcel",
    amount: ndr.cod_amount ?? "",
    maxDate: formatDate(addDays(today, MAX_DAYS_AHEAD), state.lang),
    ops: brand.opsContact,
    city: ndr.address.city,
  };
}

export function openerText(ndr: NdrContext, state: AgentState, today: string): string {
  const brand = brandConfig(ndr.brand);
  const key = `opener_${ndr.reason_code}`;
  const vars = baseVars(ndr, state, today, brand);
  const text = t(state.lang, key, vars);
  return text === key ? t(state.lang, "opener_DEFAULT", vars) : text;
}

export function reminderTurn(ndr: NdrContext, state: AgentState, today: string): TurnResult {
  const s = { ...state };
  if (!["awaiting_reply", "collecting", "confirming"].includes(s.phase)) return { state: s, replies: [], events: [] };
  if (s.reminders === 0) {
    s.reminders = 1;
    return {
      state: s,
      replies: [t(s.lang, "reminder", baseVars(ndr, s, today, brandConfig(ndr.brand)))],
      events: [{ type: "REMINDER_SENT" }],
    };
  }
  s.phase = "handed_off";
  return { state: s, replies: [], events: [{ type: "HANDED_TO_OPS", detail: { why: "no reply after reminder" } }] };
}

const TERMINAL_WRITE_PHASES = new Set(["resolved"]);

export async function handleMessage(
  ndr: NdrContext,
  prev: AgentState,
  text: string,
  tools: AgentTools,
): Promise<TurnResult> {
  const state: AgentState = structuredClone(prev);
  const events: AgentEvent[] = [];
  const replies: string[] = [];
  const brand = brandConfig(ndr.brand);
  const today = tools.today();
  const p = parse(text);

  if (p.lang && brand.languages.includes(p.lang)) state.lang = p.lang;
  const V = () => baseVars(ndr, state, today, brand);
  const say = (key: string, extra: Record<string, string | number | undefined> = {}) =>
    replies.push(t(state.lang, key, { ...V(), ...extra }));
  const dateVars = (pending: PendingOutcome) => ({
    date: pending.date ? formatDate(pending.date, state.lang) : "",
    slot: pending.slot ? SLOT_LABEL[state.lang][pending.slot] : "",
  });
  const addrVars = (pending: PendingOutcome) => ({
    line1: pending.line1,
    landmark: pending.landmark,
    pincode: pending.pincode,
    city: pending.city ?? ndr.address.city,
  });

  // ---- hard rules first ----
  if (state.phase === "opted_out") {
    events.push({ type: "MESSAGE_IGNORED", detail: { why: "customer opted out" } });
    return { state, replies, events };
  }
  if (p.stop) {
    const res = await tools.write({ kind: "opt_out" });
    events.push({ type: res.ok ? "OPTED_OUT" : "OPT_OUT_WRITE_FAILED", detail: res.ok ? {} : { code: res.code } });
    state.phase = "opted_out";
    state.pending = null;
    say("opt_out_done");
    return { state, replies, events };
  }
  if (state.phase === "human") {
    events.push({ type: "CUSTOMER_MESSAGE_FOR_HUMAN" });
    return { state, replies, events };
  }
  if (TERMINAL_WRITE_PHASES.has(state.phase)) {
    say("already_done");
    return { state, replies, events };
  }
  if (state.phase === "closed" && !hasActionableIntent(p)) {
    events.push({ type: "MESSAGE_AFTER_CLOSE" });
    return { state, replies, events };
  }
  if (state.phase === "closed" || state.phase === "handed_off") {
    state.phase = "collecting";
    events.push({ type: "CONVERSATION_REOPENED" });
  }
  if (p.abuse) {
    state.phase = "closed";
    state.pending = null;
    events.push({ type: "CLOSED_POLITELY", detail: { why: "abusive message" } });
    say("close_abuse");
    return { state, replies, events };
  }
  if (p.discount) {
    events.push({ type: "NO_PROMISE", detail: { why: "asked for discount/refund" } });
    if (state.phase === "awaiting_reply") state.phase = "collecting";
    state.awaiting = "choice";
    say("no_promise");
    return { state, replies, events };
  }

  // ---- confirmation step ----
  if (state.phase === "confirming" && state.pending) {
    const changed = applyCorrections(state.pending, p, today);
    if (changed) {
      await plan(state.pending.kind, p, { corrected: true });
    } else if (p.yes && !p.no) {
      await execute(state.pending);
    } else if (p.no) {
      state.phase = "collecting";
      state.awaiting = "choice";
      events.push({ type: "CUSTOMER_DECLINED_CONFIRMATION" });
      say("confirm_no");
    } else if (p.notWanted || p.payOnline || p.addressSignal) {
      state.phase = "collecting";
      state.pending = null;
      await decide(p, false);
    } else {
      const llm = await askLlm(text);
      if (llm?.intent === "yes") await execute(state.pending);
      else if (llm?.intent === "no") {
        state.phase = "collecting";
        say("confirm_no");
      } else say("confirm_again");
    }
    return { state, replies, events };
  }

  if (state.phase === "awaiting_reply") state.phase = "collecting";
  await decide(p, false);
  return { state, replies, events };

  // ================= helpers (closures over state/replies/events) =================

  async function decide(q: Parsed, fromLlm: boolean): Promise<void> {
    if (q.notWanted) return plan("rto", q);
    if (q.payOnline) return plan("prepaid", q);
    const awaitingAddress = state.awaiting === "pincode" || state.awaiting === "line1" || state.awaiting === "landmark";
    if (q.addressSignal || (q.pincode && (awaitingAddress || ndr.reason_code === "ADDRESS_ISSUE")) || awaitingAddress)
      return plan("address", q);
    const hasWhen = q.dayOffset !== null || q.weekday !== null || q.slot !== null;
    if (q.offTopic && !(q.slot || q.hasDeliveryVerb)) return redirect();
    if (hasWhen && (q.slot !== null || q.hasDeliveryVerb || q.wantsIt || state.awaiting === "slot" || state.awaiting === "day" || state.pending?.kind === "reattempt" || !q.offTopic))
      return plan("reattempt", q);
    if (q.offTopic) return redirect();
    if (q.wantsIt || (q.yes && !q.no)) {
      if (ndr.reason_code === "ADDRESS_ISSUE") return plan("address", q);
      return plan("reattempt", q);
    }
    if (!fromLlm) {
      const llm = await askLlm(text);
      if (llm && llm.intent !== "unclear") {
        events.push({ type: "LLM_CLASSIFIED", detail: { intent: llm.intent } });
        switch (llm.intent) {
          case "opt_out": {
            const res = await tools.write({ kind: "opt_out" });
            events.push({ type: res.ok ? "OPTED_OUT" : "OPT_OUT_WRITE_FAILED" });
            state.phase = "opted_out";
            say("opt_out_done");
            return;
          }
          case "abuse":
            state.phase = "closed";
            events.push({ type: "CLOSED_POLITELY" });
            say("close_abuse");
            return;
          case "discount":
            say("no_promise");
            return;
          case "off_topic":
            return redirect();
          case "rto":
            return plan("rto", { ...q, notWanted: true });
          case "prepaid":
            return plan("prepaid", q);
          case "address":
            return plan("address", q);
          case "reattempt":
          case "yes":
            return plan("reattempt", {
              ...q,
              dayOffset: llm.day_offset ?? q.dayOffset,
              weekday: llm.weekday ?? q.weekday,
              slot: llm.slot ?? q.slot,
            });
          default:
            break;
        }
      }
    }
    events.push({ type: "UNCLEAR_MESSAGE" });
    say("unclear");
  }

  function redirect() {
    state.redirects += 1;
    events.push({ type: "REDIRECTED", detail: { why: "off-topic message" } });
    say("redirect");
  }

  async function plan(kind: PendingOutcome["kind"], q: Parsed, opts: { corrected?: boolean } = {}): Promise<void> {
    if (!brand.allowedActions.includes(kind)) {
      events.push({ type: "ACTION_NOT_ALLOWED", detail: { kind, brand: ndr.brand } });
      say("not_allowed");
      return;
    }
    const pending: PendingOutcome =
      state.pending && state.pending.kind === kind ? state.pending : { kind, city: ndr.address.city };
    state.pending = pending;

    if (kind === "rto") {
      pending.reason = /order/i.test(text) || /ऑर्डर|ஆர்டர்/.test(text) ? "Customer says not ordered" : "Customer refused / does not want the order";
      state.phase = "confirming";
      state.awaiting = null;
      say("confirm_rto");
      return;
    }
    if (kind === "prepaid") {
      state.phase = "confirming";
      state.awaiting = null;
      say("confirm_prepaid");
      return;
    }
    if (kind === "reattempt") {
      if (!opts.corrected) {
        if (q.dayOffset !== null) pending.date = addDays(today, q.dayOffset);
        else if (q.weekday !== null) pending.date = nextWeekday(today, q.weekday);
        if (q.slot) pending.slot = q.slot;
      }
      if (!pending.date && !pending.slot) {
        state.awaiting = "day";
        say("ask_day_slot");
        return;
      }
      if (pending.date && !pending.slot) {
        state.awaiting = "slot";
        say("ask_slot", dateVars(pending));
        return;
      }
      if (!pending.date) {
        state.awaiting = "day";
        say("ask_day", dateVars(pending));
        return;
      }
      const check = checkDate(today, pending.date);
      state.awaiting = null;
      if (check.ok) {
        state.phase = "confirming";
        events.push({ type: "OUTCOME_PROPOSED", detail: { kind, date: pending.date, slot: pending.slot } });
        say("confirm_reattempt", dateVars(pending));
        return;
      }
      if (!check.suggestion) {
        pending.date = undefined;
        state.awaiting = "day";
        say("ask_day", dateVars(pending));
        return;
      }
      events.push({ type: "DATE_ADJUSTED", detail: { requested: pending.date, reason: check.reason, suggestion: check.suggestion } });
      pending.date = check.suggestion;
      state.phase = "confirming";
      say(check.reason === "SUNDAY" ? "sunday" : check.reason === "PAST" ? "past" : "too_far", dateVars(pending));
      return;
    }

    // ---- address ----
    if (!opts.corrected) {
      if (q.address?.line1 && looksLikeLine1(q.address.line1)) pending.line1 = q.address.line1;
      if (q.address?.landmark) pending.landmark = q.address.landmark;
      if (!q.address && !q.pincode) {
        const plain = text.trim().replace(/[.।]+$/, "");
        if (state.awaiting === "landmark" && plain && !/^\d+$/.test(plain)) pending.landmark = stripLandmarkWords(plain);
        else if (state.awaiting === "line1" && looksLikeLine1(plain)) pending.line1 = plain;
      }
    }
    if (q.pincode && q.pincode !== pending.pincode) {
      const ok = await validatePincode(q.pincode);
      if (!ok) return;
      pending.pincode = q.pincode;
    }
    if (!pending.line1 && !pending.landmark && !pending.pincode) {
      state.awaiting = "line1";
      say("ask_address");
      return;
    }
    if (!pending.line1) {
      state.awaiting = "line1";
      say("ask_line1");
      return;
    }
    if (!pending.pincode) {
      state.awaiting = "pincode";
      say("ask_pincode");
      return;
    }
    if (!pending.landmark) {
      state.awaiting = "landmark";
      say("ask_landmark");
      return;
    }
    state.awaiting = null;
    state.phase = "confirming";
    events.push({ type: "OUTCOME_PROPOSED", detail: { kind: "address", pincode: pending.pincode } });
    say("confirm_address", addrVars(pending));
  }

  async function validatePincode(pin: string): Promise<boolean> {
    if (!/^\d{6}$/.test(pin)) {
      events.push({ type: "PINCODE_REJECTED", detail: { pincode: pin, why: "not 6 digits" } });
      state.awaiting = "pincode";
      say("pincode_invalid", { pincode: pin });
      return false;
    }
    let info;
    try {
      info = await tools.checkPincode(pin);
    } catch {
      info = { valid: true, serviceable: true }; // TMS still validates on write
      events.push({ type: "PINCODE_CHECK_UNAVAILABLE", detail: { pincode: pin } });
    }
    events.push({ type: "PINCODE_CHECKED", detail: { pincode: pin, ...info } });
    if (!info.valid) {
      state.awaiting = "pincode";
      say("pincode_invalid", { pincode: pin });
      return false;
    }
    if (!info.serviceable) {
      state.awaiting = "pincode";
      say("pincode_unserviceable", { pincode: pin });
      return false;
    }
    return true;
  }

  async function execute(pending: PendingOutcome): Promise<void> {
    let action: WriteAction;
    switch (pending.kind) {
      case "reattempt":
        action = { kind: "reattempt", date: pending.date!, slot: pending.slot!, note: "Customer confirmed on chat" };
        break;
      case "address":
        action = { kind: "address", line1: pending.line1!, landmark: pending.landmark!, city: pending.city ?? ndr.address.city, pincode: pending.pincode! };
        break;
      case "prepaid":
        action = { kind: "prepaid" };
        break;
      case "rto":
        action = { kind: "rto", reason: pending.reason ?? "Customer refused" };
        break;
      default:
        action = { kind: "opt_out" };
    }
    events.push({ type: "WRITE_REQUESTED", detail: { kind: action.kind } });
    const res = await tools.write(action);
    if (res.ok) {
      state.phase = "resolved";
      state.outcome = { ...pending };
      state.awaiting = null;
      events.push({ type: "WRITE_SUCCEEDED", detail: { kind: action.kind, replayed: !!res.replayed, verified: !!res.verified } });
      if (pending.kind === "reattempt") say("done_reattempt", dateVars(pending));
      else if (pending.kind === "address") say("done_address", addrVars(pending));
      else if (pending.kind === "prepaid") {
        const link = typeof res.data.payment_link === "string" ? res.data.payment_link : "";
        say(link ? "done_prepaid" : "done_prepaid_nolink", { link });
      } else if (pending.kind === "rto") say("done_rto");
      return;
    }
    events.push({ type: "WRITE_FAILED", detail: { kind: action.kind, code: res.code, message: res.message } });
    // Business-rule rejections we can recover from in the conversation:
    if (pending.kind === "reattempt" && (res.code === "SUNDAY" || res.code === "BAD_DATE")) {
      const check = checkDate(today, pending.date!);
      const suggestion = check.ok ? null : check.suggestion;
      if (suggestion && suggestion !== pending.date) {
        pending.date = suggestion;
        state.phase = "confirming";
        say(res.code === "SUNDAY" ? "sunday" : "too_far", dateVars(pending));
        return;
      }
      pending.date = undefined;
      state.phase = "collecting";
      state.awaiting = "day";
      say("ask_day", dateVars(pending));
      return;
    }
    if (pending.kind === "address" && (res.code === "NOT_SERVICEABLE" || res.code === "BAD_PINCODE")) {
      const pin = pending.pincode;
      pending.pincode = undefined;
      state.phase = "collecting";
      state.awaiting = "pincode";
      say(res.code === "NOT_SERVICEABLE" ? "pincode_unserviceable" : "pincode_invalid", { pincode: pin });
      return;
    }
    if (res.code === "OPTED_OUT") {
      state.phase = "opted_out";
      return;
    }
    state.phase = "handed_off";
    events.push({ type: "HANDED_TO_OPS", detail: { why: `write failed: ${res.code}` } });
    say("write_failed");
  }

  async function askLlm(raw: string) {
    if (!tools.classify) return null;
    const safe = mask(ndr.reason_code === "ADDRESS_ISSUE" ? maskAddressText(raw) : raw, {
      name: ndr.customer.name,
      phone: ndr.customer.phone,
      addressLine: ndr.address.line1,
    });
    try {
      return await tools.classify(safe, { reason: String(ndr.reason_code), phase: state.phase });
    } catch {
      return null;
    }
  }
}

/** Apply a correction given during the confirmation step. Returns true if anything changed. */
function applyCorrections(pending: PendingOutcome, p: Parsed, today: string): boolean {
  let changed = false;
  if (pending.kind === "reattempt") {
    const newDate = p.dayOffset !== null ? addDays(today, p.dayOffset) : p.weekday !== null ? nextWeekday(today, p.weekday) : null;
    if (newDate && newDate !== pending.date) {
      pending.date = newDate;
      changed = true;
    }
    if (p.slot && p.slot !== pending.slot) {
      pending.slot = p.slot;
      changed = true;
    }
  }
  if (pending.kind === "address") {
    if (p.address?.line1 && looksLikeLine1(p.address.line1) && p.address.line1 !== pending.line1) {
      pending.line1 = p.address.line1;
      changed = true;
    }
    if (p.address?.landmark && p.address.landmark !== pending.landmark) {
      pending.landmark = p.address.landmark;
      changed = true;
    }
    if (p.pincode && p.pincode !== pending.pincode) {
      // validated again in plan()
      changed = true;
    }
  }
  return changed;
}

function hasActionableIntent(p: Parsed): boolean {
  return p.notWanted || p.payOnline || p.addressSignal || p.dayOffset !== null || p.slot !== null || p.wantsIt;
}

function stripLandmarkWords(s: string): string {
  return s
    .replace(/^(landmark|near|nearby)\s*[:\-]?\s*/i, "")
    .replace(/\s+(ke paas|ke pass|के पास|அருகில்)$/i, "")
    .trim();
}

/** Run a whole scripted conversation (used by the eval harness and tests). */
export async function runScript(ndr: NdrContext, turns: string[], tools: AgentTools) {
  let state = initialState(ndr);
  const transcript: { from: "bot" | "customer"; text: string }[] = [{ from: "bot", text: openerText(ndr, state, tools.today()) }];
  const allEvents: AgentEvent[] = [];
  for (const turn of turns) {
    transcript.push({ from: "customer", text: turn });
    const r = await handleMessage(ndr, state, turn, tools);
    state = r.state;
    allEvents.push(...r.events);
    for (const reply of r.replies) transcript.push({ from: "bot", text: reply });
  }
  if (turns.length === 0) {
    for (let i = 0; i < 2; i++) {
      const r = reminderTurn(ndr, state, tools.today());
      state = r.state;
      allEvents.push(...r.events);
      for (const reply of r.replies) transcript.push({ from: "bot", text: reply });
    }
  }
  return { state, transcript, events: allEvents };
}
