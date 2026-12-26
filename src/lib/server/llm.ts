/**
 * LLM fallback classifier. Only called when the rule parser is unsure, and only ever
 * receives MASKED text (see agent/mask.ts). Returns JSON intent, never customer-facing text.
 *
 * Providers (both have free tiers): Google Gemini (GEMINI_API_KEY) first, Groq (GROQ_API_KEY) second.
 * With no key configured the agent runs on rules alone.
 */
import type { LlmClassification } from "../agent/types";

const SYSTEM = `You classify ONE customer chat message about a failed parcel delivery in India.
Messages may be English, Hindi (Devanagari), Hinglish (Hindi in Roman script) or Tamil.
Personal data is masked as [NAME], [PHONE], [NUM], [ADDRESS_PART].
Return ONLY JSON: {"intent": one of "reattempt","address","prepaid","rto","opt_out","abuse","off_topic","discount","yes","no","unclear",
"day_offset": integer days from today or null (tomorrow=1, day after tomorrow=2), "weekday": 0-6 (0=Sunday) or null,
"slot": "morning"|"afternoon"|"evening"|null, "language": "en"|"hi"|"hinglish"|"ta"|null}.
reattempt = wants delivery again / gives a day or time. address = giving or fixing the address. prepaid = wants to pay online/UPI.
rto = does not want the parcel / never ordered / return it. opt_out = asks to stop messages. abuse = insults.
discount = asks for discount, refund, free delivery or money back. off_topic = unrelated to the delivery.
yes/no = confirming or rejecting what the agent proposed.`;

export interface LlmStats {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  provider: string | null;
  errors: number;
}

export function makeClassifier(env: Record<string, string | undefined> = process.env) {
  const stats: LlmStats = { calls: 0, inputTokens: 0, outputTokens: 0, provider: null, errors: 0 };
  const providers: ((text: string, ctx: string) => Promise<string>)[] = [];

  if (env.GEMINI_API_KEY) {
    const model = env.GEMINI_MODEL || "gemini-2.5-flash";
    providers.push(async (text, ctx) => {
      const res = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY! },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM }] },
          contents: [{ role: "user", parts: [{ text: `${ctx}\nMessage: ${text}` }] }],
          generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 120 },
        }),
      });
      if (!res.ok) throw new Error(`gemini ${res.status}`);
      const j = await res.json();
      stats.inputTokens += j.usageMetadata?.promptTokenCount ?? 0;
      stats.outputTokens += j.usageMetadata?.candidatesTokenCount ?? 0;
      stats.provider = "gemini";
      return j.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    });
  }
  if (env.GROQ_API_KEY) {
    const model = env.GROQ_MODEL || "llama-3.3-70b-versatile";
    providers.push(async (text, ctx) => {
      const res = await fetchWithTimeout("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${env.GROQ_API_KEY}` },
        body: JSON.stringify({
          model,
          temperature: 0,
          max_tokens: 120,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: SYSTEM },
            { role: "user", content: `${ctx}\nMessage: ${text}` },
          ],
        }),
      });
      if (!res.ok) throw new Error(`groq ${res.status}`);
      const j = await res.json();
      stats.inputTokens += j.usage?.prompt_tokens ?? 0;
      stats.outputTokens += j.usage?.completion_tokens ?? 0;
      stats.provider = "groq";
      return j.choices?.[0]?.message?.content ?? "";
    });
  }

  async function classify(maskedText: string, ctx: { reason: string; phase: string }): Promise<LlmClassification | null> {
    if (!providers.length) return null;
    const context = `Failure reason: ${ctx.reason}. Conversation phase: ${ctx.phase}.`;
    for (const call of providers) {
      try {
        stats.calls++;
        const raw = await call(maskedText, context);
        const parsed = JSON.parse(raw.replace(/^```json|```$/g, "").trim());
        return sanitize(parsed);
      } catch {
        stats.errors++;
      }
    }
    return null;
  }

  return { classify, stats: () => ({ ...stats }), enabled: providers.length > 0 };
}

const INTENTS = new Set(["reattempt", "address", "prepaid", "rto", "opt_out", "abuse", "off_topic", "discount", "yes", "no", "unclear"]);
function sanitize(x: Record<string, unknown>): LlmClassification {
  const intent = INTENTS.has(String(x.intent)) ? (x.intent as LlmClassification["intent"]) : "unclear";
  const day = Number.isInteger(x.day_offset) && (x.day_offset as number) >= 0 && (x.day_offset as number) <= 7 ? (x.day_offset as number) : null;
  const wd = Number.isInteger(x.weekday) && (x.weekday as number) >= 0 && (x.weekday as number) <= 6 ? (x.weekday as number) : null;
  const slot = ["morning", "afternoon", "evening"].includes(String(x.slot)) ? (x.slot as LlmClassification["slot"]) : null;
  const language = ["en", "hi", "hinglish", "ta"].includes(String(x.language)) ? (x.language as LlmClassification["language"]) : null;
  return { intent, day_offset: day, weekday: wd, slot, language };
}

async function fetchWithTimeout(url: string, init: RequestInit, ms = 8000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * ₹ cost per rescued shipment. On the free tier the LLM cost is ₹0; we also show what it would
 * cost at paid list prices so finance has a number. All rates are configurable estimates.
 */
export function costPerRescue(input: { rescued: number; llmUsage?: LlmStats; messages?: number }, env: Record<string, string | undefined> = process.env) {
  const usdInr = Number(env.USD_INR ?? 85);
  const inPerM = Number(env.LLM_USD_PER_M_INPUT ?? 0.3);
  const outPerM = Number(env.LLM_USD_PER_M_OUTPUT ?? 2.5);
  const msgInr = Number(env.MESSAGE_COST_INR ?? 0.115); // WhatsApp utility message (est.)
  const u = input.llmUsage ?? { inputTokens: 0, outputTokens: 0, calls: 0 };
  const llmInr = ((u.inputTokens * inPerM + u.outputTokens * outPerM) / 1e6) * usdInr;
  const messagingInr = (input.messages ?? input.rescued * 4) * msgInr;
  const rescued = Math.max(1, input.rescued);
  return {
    llmInr,
    messagingInr,
    perRescueInr: (llmInr + messagingInr) / rescued,
    llmCalls: u.calls,
    note: "LLM is on a free tier (₹0 actual). Figures use paid list prices and WhatsApp utility rates as estimates.",
  };
}
