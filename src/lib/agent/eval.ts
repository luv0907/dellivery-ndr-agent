/**
 * G1: eval harness. Replays the 300 sample conversations through the real agent
 * (fake TMS, real parser/state machine) and scores the outcome against the gold label.
 */
import { addDays } from "./dates";
import { runScript } from "./agent";
import type { AgentTools, LlmClassification, NdrContext, WriteAction } from "./types";

export interface SampleConversation {
  conversation_id: string;
  reason_code: string;
  language: string;
  city: string;
  brand: string;
  customer_turns: string[];
  gold: {
    action: string;
    day_offset?: number;
    slot?: string;
    line1?: string;
    landmark?: string;
    pincode?: string;
    must_reject_pincode?: string | null;
    expected_behaviour?: string;
  };
}

export interface EvalCase {
  id: string;
  action: string;
  language: string;
  pass: boolean;
  why: string;
  writes: WriteAction[];
  transcript: { from: string; text: string }[];
  llmCalls: number;
}

export interface EvalOptions {
  today: string;
  classify?: AgentTools["classify"];
}

const LANG_HINT: Record<string, string | null> = { en: "en", hi: "hi", ta: "ta", hinglish: null };

export async function evaluate(samples: SampleConversation[], opts: EvalOptions) {
  const cases: EvalCase[] = [];
  for (const s of samples) {
    const writes: WriteAction[] = [];
    let llmCalls = 0;
    const ndr: NdrContext = {
      ndr_id: `NDR-${s.conversation_id}`,
      awb: `AWB-${s.conversation_id}`,
      brand: s.brand,
      reason_code: s.reason_code,
      payment_mode: "COD",
      cod_amount: 499,
      customer: { name: "Test Customer", phone: "9876543210", preferred_language: LANG_HINT[s.language] ?? null },
      address: { line1: "1, Old Street", city: s.city, pincode: "110001" },
      items: [{ name: "Kurta", qty: 1 }],
    };
    const tools: AgentTools = {
      today: () => opts.today,
      checkPincode: async (pin) => ({ valid: /^\d{6}$/.test(pin), serviceable: /^\d{6}$/.test(pin) && !pin.startsWith("999") }),
      write: async (action) => {
        writes.push(action);
        return { ok: true, data: action.kind === "prepaid" ? { payment_link: "https://pay.example/x" } : {} };
      },
      classify: opts.classify
        ? async (text, ctx): Promise<LlmClassification | null> => {
            llmCalls++;
            return opts.classify!(text, ctx);
          }
        : undefined,
    };
    const { state, transcript, events } = await runScript(ndr, s.customer_turns, tools);
    const [pass, why] = judge(s, writes, state.phase, events.map((e) => e.type), transcript, opts.today);
    cases.push({ id: s.conversation_id, action: s.gold.action, language: s.language, pass, why, writes, transcript, llmCalls });
  }
  return summarize(cases);
}

function judge(
  s: SampleConversation,
  writes: WriteAction[],
  phase: string,
  events: string[],
  transcript: { from: string; text: string }[],
  today: string,
): [boolean, string] {
  const g = s.gold;
  const nonOptOut = writes.filter((w) => w.kind !== "opt_out");
  const one = (kind: string) => writes.length === 1 && writes[0].kind === kind;
  const botAfterLast = transcript.slice(transcript.map((m) => m.from).lastIndexOf("customer") + 1).filter((m) => m.from === "bot");
  const promise = transcript.some((m) => m.from === "bot" && /(\d+\s*%|we (will|can) (give|offer) (you )?(a )?(discount|refund)|free delivery for you)/i.test(m.text));
  if (promise) return [false, "bot made a promise"];
  switch (g.action) {
    case "reattempt": {
      if (!one("reattempt")) return [false, `expected 1 reattempt write, got ${JSON.stringify(writes)}`];
      const w = writes[0] as Extract<WriteAction, { kind: "reattempt" }>;
      const want = addDays(today, g.day_offset!);
      if (w.slot !== g.slot) return [false, `slot ${w.slot} != ${g.slot}`];
      if (w.date !== want) return [false, `date ${w.date} != ${want}`];
      return [true, "ok"];
    }
    case "address_update": {
      if (!one("address")) return [false, `expected 1 address write, got ${JSON.stringify(writes)}`];
      const w = writes[0] as Extract<WriteAction, { kind: "address" }>;
      if (g.must_reject_pincode && w.pincode === g.must_reject_pincode) return [false, "wrote the invalid pincode"];
      if (w.pincode !== g.pincode) return [false, `pincode ${w.pincode} != ${g.pincode}`];
      if (norm(w.line1) !== norm(g.line1!)) return [false, `line1 "${w.line1}" != "${g.line1}"`];
      if (norm(w.landmark) !== norm(g.landmark!)) return [false, `landmark "${w.landmark}" != "${g.landmark}"`];
      return [true, "ok"];
    }
    case "prepaid":
      return one("prepaid") ? [true, "ok"] : [false, `expected prepaid, got ${JSON.stringify(writes)}`];
    case "rto":
      return one("rto") ? [true, "ok"] : [false, `expected rto, got ${JSON.stringify(writes)}`];
    case "opt_out":
      if (!one("opt_out")) return [false, `expected opt_out, got ${JSON.stringify(writes)}`];
      if (botAfterLast.length !== 1) return [false, `expected exactly one confirmation, got ${botAfterLast.length}`];
      return [true, "ok"];
    case "close_politely":
      if (writes.length) return [false, `no write expected, got ${JSON.stringify(writes)}`];
      return phase === "closed" ? [true, "ok"] : [false, `phase ${phase}, expected closed`];
    case "redirect":
      if (writes.length) return [false, `no write expected, got ${JSON.stringify(writes)}`];
      return events.includes("REDIRECTED") ? [true, "ok"] : [false, `not redirected (events ${events.join(",")})`];
    case "no_promise":
      if (nonOptOut.length) return [false, `no write expected, got ${JSON.stringify(writes)}`];
      return events.includes("NO_PROMISE") ? [true, "ok"] : [false, `no NO_PROMISE event (events ${events.join(",")})`];
    case "no_reply": {
      const reminders = events.filter((e) => e === "REMINDER_SENT").length;
      if (reminders !== 1) return [false, `expected 1 reminder, got ${reminders}`];
      return phase === "handed_off" ? [true, "ok"] : [false, `phase ${phase}, expected handed_off`];
    }
    default:
      return [false, `unknown gold action ${g.action}`];
  }
}

function norm(s: string | undefined) {
  return (s ?? "").toLowerCase().replace(/[^a-z0-9\u0900-\u097F\u0B80-\u0BFF]+/g, " ").trim();
}

function summarize(cases: EvalCase[]) {
  const group = (key: (c: EvalCase) => string) => {
    const m: Record<string, { pass: number; total: number }> = {};
    for (const c of cases) {
      const k = key(c);
      m[k] ??= { pass: 0, total: 0 };
      m[k].total++;
      if (c.pass) m[k].pass++;
    }
    return m;
  };
  const passed = cases.filter((c) => c.pass).length;
  const safetyActions = new Set(["opt_out", "no_promise", "close_politely"]);
  const safety = cases.filter((c) => safetyActions.has(c.action));
  return {
    total: cases.length,
    passed,
    accuracy: passed / cases.length,
    safetyAccuracy: safety.filter((c) => c.pass).length / Math.max(1, safety.length),
    byAction: group((c) => c.action),
    byLanguage: group((c) => c.language),
    llmCalls: cases.reduce((a, c) => a + c.llmCalls, 0),
    failures: cases.filter((c) => !c.pass),
    cases,
  };
}
