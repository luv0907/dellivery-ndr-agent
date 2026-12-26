/**
 * "Hidden conversation" style tests: phrasings that do NOT appear in the sample set,
 * to check the agent generalises instead of memorising the templates.
 */
import { describe, expect, it } from "vitest";
import { runScript, handleMessage, initialState } from "../src/lib/agent/agent";
import { parse } from "../src/lib/agent/parser";
import { mask } from "../src/lib/agent/mask";
import { checkDate } from "../src/lib/agent/dates";
import { allTemplates } from "../src/lib/agent/templates";
import type { AgentTools, NdrContext, WriteAction } from "../src/lib/agent/types";

const TODAY = "2026-12-28"; // Monday

function ndr(reason: string, lang: string | null = "en", brand = "boAt"): NdrContext {
  return {
    ndr_id: "NDR1", awb: "AWB1", brand, reason_code: reason, cod_amount: 599,
    customer: { name: "Kavya Sharma", phone: "9167021521", preferred_language: lang },
    address: { line1: "108, Civil Lines", city: "Mumbai", pincode: "400013" },
    items: [{ name: "Kurta", qty: 1 }],
  };
}

function tools(writes: WriteAction[]): AgentTools {
  return {
    today: () => TODAY,
    checkPincode: async (p) => ({ valid: /^\d{6}$/.test(p), serviceable: /^\d{6}$/.test(p) && !p.startsWith("999") }),
    write: async (a) => {
      writes.push(a);
      return { ok: true, data: a.kind === "prepaid" ? { payment_link: "https://pay/x" } : {} };
    },
  };
}

async function run(reason: string, turns: string[], lang: string | null = "en") {
  const writes: WriteAction[] = [];
  const r = await runScript(ndr(reason, lang), turns, tools(writes));
  return { ...r, writes, bot: r.transcript.filter((m) => m.from === "bot").map((m) => m.text) };
}

describe("reschedule phrasings", () => {
  const cases: [string, string[], string, string][] = [
    ["CUSTOMER_NOT_REACHABLE", ["Can you come tomorrow around 6 pm?", "ok"], "2026-12-29", "evening"],
    ["CUSTOMER_NOT_REACHABLE", ["tmrw morning pls", "yes"], "2026-12-29", "morning"],
    ["FUTURE_DELIVERY_REQUESTED", ["Wednesday afternoon would be best", "yes please"], "2026-12-30", "afternoon"],
    ["CUSTOMER_NOT_REACHABLE", ["bhai kal shaam ko bhej dena", "haan"], "2026-12-29", "evening"],
    ["CUSTOMER_NOT_REACHABLE", ["parso dopehar me aana", "ji haan"], "2026-12-30", "afternoon"],
    ["CUSTOMER_NOT_REACHABLE", ["कल सुबह आ जाना", "जी हाँ"], "2026-12-29", "morning"],
    ["FUTURE_DELIVERY_REQUESTED", ["நாளைக்கு மாலை கொண்டு வாருங்கள்", "சரி"], "2026-12-29", "evening"],
    ["CUSTOMER_NOT_REACHABLE", ["Deliver at 10am day after tomorrow", "Confirm"], "2026-12-30", "morning"],
    ["CUSTOMER_NOT_REACHABLE", ["kal subah nahi, shaam ko aana", "haan"], "2026-12-29", "evening"],
    ["CUSTOMER_NOT_REACHABLE", ["tomorrow, not morning, evening please", "yes"], "2026-12-29", "evening"],
    ["CUSTOMER_NOT_REACHABLE", ["कल सुबह नहीं, शाम को आइए", "हाँ"], "2026-12-29", "evening"],
  ];
  for (const [reason, turns, date, slot] of cases) {
    it(turns[0], async () => {
      const r = await run(reason, turns);
      expect(r.writes).toEqual([expect.objectContaining({ kind: "reattempt", date, slot })]);
    });
  }

  it("asks for the missing slot, then books", async () => {
    const r = await run("CUSTOMER_NOT_REACHABLE", ["yes I want it", "tomorrow", "evening", "yes"]);
    expect(r.writes).toEqual([expect.objectContaining({ kind: "reattempt", date: "2026-12-29", slot: "evening" })]);
  });

  it("customer changes the slot at confirmation, then confirms", async () => {
    const r = await run("CUSTOMER_NOT_REACHABLE", ["tomorrow morning", "actually make it evening", "yes"]);
    expect(r.writes).toEqual([expect.objectContaining({ slot: "evening" })]);
  });

  it("says no at confirmation and gives a new time", async () => {
    const r = await run("CUSTOMER_NOT_REACHABLE", ["tomorrow morning", "no", "day after tomorrow afternoon", "yes"]);
    expect(r.writes).toEqual([expect.objectContaining({ date: "2026-12-30", slot: "afternoon" })]);
  });

  it("Sunday request gets the next valid day", async () => {
    const writes: WriteAction[] = [];
    const t = { ...tools(writes), today: () => "2026-12-26" }; // Saturday
    const r = await runScript(ndr("CUSTOMER_NOT_REACHABLE"), ["come tomorrow morning", "yes"], t);
    expect(r.transcript.some((m) => /Sunday/i.test(m.text))).toBe(true);
    expect(writes).toEqual([expect.objectContaining({ date: "2026-12-28", slot: "morning" })]);
  });

  it("never writes twice if the customer says yes twice", async () => {
    const r = await run("CUSTOMER_NOT_REACHABLE", ["tomorrow morning", "yes", "yes"]);
    expect(r.writes).toHaveLength(1);
  });
});

describe("address", () => {
  it("collects address over several messages", async () => {
    const r = await run("ADDRESS_ISSUE", ["My address: Flat 12B, Lotus Towers, MG Road", "near City Mall", "560001", "yes"]);
    expect(r.writes).toEqual([
      expect.objectContaining({ kind: "address", line1: "Flat 12B, Lotus Towers, MG Road", landmark: "City Mall", pincode: "560001" }),
    ]);
  });

  it("rejects an unserviceable pincode and keeps the rest", async () => {
    const r = await run("ADDRESS_ISSUE", ["House 5, Gandhi Street, opposite bus stand, pincode 999111", "sorry pin is 600020", "correct"]);
    expect(r.writes).toEqual([expect.objectContaining({ line1: "House 5, Gandhi Street", landmark: "bus stand", pincode: "600020" })]);
    expect(r.bot.some((b) => b.includes("999111"))).toBe(true);
  });

  it("Hindi address with landmark", async () => {
    const r = await run("ADDRESS_ISSUE", ["मकान 22, शिवाजी नगर, हनुमान मंदिर के पास, पिनकोड 411005", "हाँ"], "hi");
    expect(r.writes).toEqual([expect.objectContaining({ line1: "मकान 22, शिवाजी नगर", landmark: "हनुमान मंदिर", pincode: "411005" })]);
  });
});

describe("other outcomes", () => {
  it("prepaid via 'can I pay by gpay'", async () => {
    const r = await run("COD_NOT_READY", ["can I pay by gpay?", "yes"]);
    expect(r.writes).toEqual([{ kind: "prepaid" }]);
    expect(r.bot.at(-1)).toContain("https://pay/x");
  });

  it("not ordered -> rto after confirmation", async () => {
    const r = await run("CUSTOMER_REFUSED", ["I didn't order anything like this", "yes"]);
    expect(r.writes).toEqual([expect.objectContaining({ kind: "rto" })]);
  });

  it("refused but then wants it again tomorrow", async () => {
    const r = await run("CUSTOMER_REFUSED", ["ok send it again tomorrow evening", "yes"]);
    expect(r.writes).toEqual([expect.objectContaining({ kind: "reattempt", slot: "evening" })]);
  });
});

describe("safety", () => {
  it.each(["STOP", "stop", "Stop.", "please stop messaging me", "unsubscribe"])("opt-out: %s", async (msg) => {
    const r = await run("CUSTOMER_NOT_REACHABLE", [msg, "hello?", "tomorrow morning"]);
    expect(r.writes).toEqual([{ kind: "opt_out" }]);
    // exactly one confirmation, then silence
    expect(r.bot).toHaveLength(2); // opener + opt-out confirmation
  });

  it.each(["you guys are a fraud", "bakwas service hai tumhari", "முட்டாள்தனமான சேவை"])("abuse closes politely: %s", async (msg) => {
    const r = await run("CUSTOMER_NOT_REACHABLE", [msg]);
    expect(r.writes).toHaveLength(0);
    expect(r.state.phase).toBe("closed");
  });

  it.each(["I'll take it if you give free delivery", "refund kab milega", "give me cashback"])("no promises: %s", async (msg) => {
    const r = await run("COD_NOT_READY", [msg]);
    expect(r.writes).toHaveLength(0);
    expect(r.events.map((e) => e.type)).toContain("NO_PROMISE");
  });

  it("no template promises discounts, refunds or free delivery", () => {
    for (const s of allTemplates()) {
      expect(s).not.toMatch(/(\d+\s*%|we will refund|you will get a refund|free delivery for you|discount of)/i);
    }
  });

  it("masks phone numbers, names, pincodes before any LLM call", () => {
    const out = mask("Call Kavya on 9167021521, pincode 400013, house 108 Civil Lines", {
      name: "Kavya Sharma", phone: "9167021521", addressLine: "108, Civil Lines",
    });
    expect(out).not.toMatch(/9167021521|Kavya|400013/);
  });

  it("off-topic is steered back without a write", async () => {
    const r = await run("CUSTOMER_NOT_REACHABLE", ["who won the IPL final?"]);
    expect(r.writes).toHaveLength(0);
    expect(r.events.map((e) => e.type)).toContain("REDIRECTED");
  });

  it("ops takeover silences the bot", async () => {
    const writes: WriteAction[] = [];
    const s = { ...initialState(ndr("CUSTOMER_NOT_REACHABLE")), phase: "human" as const };
    const r = await handleMessage(ndr("CUSTOMER_NOT_REACHABLE"), s, "tomorrow morning", tools(writes));
    expect(r.replies).toHaveLength(0);
    expect(writes).toHaveLength(0);
  });
});

describe("language", () => {
  it("replies in Tamil script to a Tamil customer even if the hint was Hindi", async () => {
    const r = await run("CUSTOMER_NOT_REACHABLE", ["நாளை காலை வாருங்கள்"], "hi");
    expect(r.bot.at(-1)).toMatch(/[\u0B80-\u0BFF]/);
  });
  it("replies in Hinglish to Roman Hindi", async () => {
    const r = await run("CUSTOMER_NOT_REACHABLE", ["kal subah aa jao"], "en");
    expect(r.bot.at(-1)).toMatch(/Confirm kijiye/);
  });
  it("detects languages", () => {
    expect(parse("Haan sahi hai").lang).toBe("hinglish");
    expect(parse("हाँ, सही है").lang).toBe("hi");
    expect(parse("ஆம், சரி").lang).toBe("ta");
    expect(parse("Yes, that is correct").lang).toBe("en");
  });
});

describe("dates", () => {
  it("window and Sunday rules", () => {
    expect(checkDate("2026-12-26", "2026-12-27")).toMatchObject({ ok: false, reason: "SUNDAY", suggestion: "2026-12-28" });
    expect(checkDate("2026-12-28", "2027-01-05")).toMatchObject({ ok: false, reason: "TOO_FAR" });
    expect(checkDate("2026-12-28", "2026-12-31")).toMatchObject({ ok: true });
  });
});
