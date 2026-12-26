/**
 * Integration: orchestrator + in-memory Postgres (PGlite) + mock TMS with failures.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createMockTms } from "./mockTms";

const mock = createMockTms({ fail500Rate: 0.2, loseResponseRate: 0.5, seed: 7, today: "2026-12-28" });

beforeAll(() => {
  process.env.TMS_BASE_URL = "https://tms.test";
  process.env.TMS_API_KEY = "test-key";
  process.env.REMINDER_AFTER_MIN = "30";
  process.env.HANDOFF_AFTER_MIN = "60";
  vi.stubGlobal("fetch", mock.fetchImpl);
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T04:30:00Z") }); // Monday 10:00 IST
});

async function svc() {
  return import("../src/lib/server/service");
}

const ndr = (i: number, reason = "CUSTOMER_NOT_REACHABLE") => ({
  ndr_id: `NDR${i}`, awb: `AWB${i}`, brand: "boAt", reason_code: reason,
  customer: { name: "Asha Rao", phone: "9876501234", preferred_language: "en" },
  address: { line1: "1, Road", city: "Pune", pincode: "411001" }, items: [{ name: "Trimmer", qty: 1 }],
});

describe("orchestrator", () => {
  it("full flow: opener → reply → confirm → one TMS write, timeline recorded, despite lost responses", async () => {
    const s = await svc();
    const { id, messages } = await s.startConversation({ ndr: ndr(1) as never, apiKey: "test-key", storeKey: true, source: "eval" });
    expect(messages[0].text).toMatch(/couldn't reach you/);
    await s.customerMessage(id, "tomorrow evening please");
    const r = await s.customerMessage(id, "yes");
    expect(r.messages[0].text).toMatch(/rescheduled/);
    // duplicate confirmation must not double-book
    await s.customerMessage(id, "yes");
    const booked = mock.shipments.get("AWB1").timeline.filter((e: { event: string }) => e.event === "REATTEMPT_SCHEDULED");
    expect(booked).toHaveLength(1);
    const types = (await s.getEvents(id)).map((e) => e.type);
    expect(types).toEqual(expect.arrayContaining(["NDR_RECEIVED", "CONTACTED", "CUSTOMER_REPLIED", "TMS_WRITE_SENT", "TMS_WRITE_OK", "WRITE_SUCCEEDED"]));
  });

  it("STOP opts out in the TMS and blocks ops messages", async () => {
    const s = await svc();
    const { id } = await s.startConversation({ ndr: ndr(2) as never, apiKey: "test-key", storeKey: true, source: "eval" });
    const r = await s.customerMessage(id, "STOP");
    expect(r.messages).toHaveLength(1);
    expect(mock.shipments.get("AWB2").opted_out).toBe(true);
    await expect(s.takeover(id, "Priya")).rejects.toThrow(/opted out/);
    // a new conversation for the same shipment is not contacted
    const again = await s.startConversation({ ndr: ndr(2) as never, apiKey: "test-key", storeKey: true, source: "poll" });
    expect(again.messages).toHaveLength(0);
  });

  it("sends exactly one reminder, then hands to ops", async () => {
    const s = await svc();
    const { id } = await s.startConversation({ ndr: ndr(3) as never, apiKey: "test-key", storeKey: true, source: "poll" });
    const { getDb } = await import("../src/lib/server/db");
    const db = await getDb();
    await db.query("UPDATE conversations SET last_bot_at = now() - interval '45 minutes' WHERE id=$1", [id]);
    await s.runReminderSweep();
    let msgs = await s.getMessages(id);
    expect(msgs.filter((m) => m.text.includes("reminder"))).toHaveLength(1);
    await s.runReminderSweep(); // too early for hand-off
    await db.query("UPDATE conversations SET last_bot_at = now() - interval '90 minutes' WHERE id=$1", [id]);
    await s.runReminderSweep();
    msgs = await s.getMessages(id);
    expect(msgs.filter((m) => m.text.includes("reminder"))).toHaveLength(1);
    expect((await s.getConversation(id))!.phase).toBe("handed_off");
  });

  it("takeover silences the bot and lets ops reply; metrics count it", async () => {
    const s = await svc();
    const { id } = await s.startConversation({ ndr: ndr(4) as never, apiKey: "test-key", storeKey: true, source: "demo" });
    await s.takeover(id, "Priya");
    const r = await s.customerMessage(id, "hello, who is this?");
    expect(r.messages).toHaveLength(0);
    await s.opsSend(id, "Hi, Priya here.");
    await s.release(id);
    const m = (await s.metrics()) as unknown as Record<string, number>;
    expect(Number(m.contacted)).toBeGreaterThanOrEqual(4);
    expect(Number(m.rescued)).toBeGreaterThanOrEqual(1);
    const list = await s.listConversations({ phase: "opted_out" });
    expect(list.length).toBe(2); // the STOP chat + the later, never-contacted one for the same shipment
  });

  it("polling follows pagination and does not start the same NDR twice", async () => {
    const s = await svc();
    const first = await s.pollNdrs(10);
    const second = await s.pollNdrs(10);
    expect(first).toMatchObject({ started: 10 });
    expect(second).toMatchObject({ started: 10 });
    const { getDb } = await import("../src/lib/server/db");
    const db = await getDb();
    const dupes = await db.query("SELECT ndr_id, count(*) FROM conversations WHERE source='poll' GROUP BY ndr_id HAVING count(*) > 1");
    expect(dupes).toHaveLength(0);
  });
});
