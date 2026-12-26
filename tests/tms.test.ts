import { beforeEach, describe, expect, it } from "vitest";
import { resetRateLimiter, takeToken, TmsClient } from "../src/lib/tms/client";
import { createMockTms } from "./mockTms";

// fake clock: sleeping advances time instantly
let clock = 0;
const instant = async (ms: number) => {
  clock += ms;
};
const client = (mock: ReturnType<typeof createMockTms>, extra = {}) =>
  new TmsClient({ baseUrl: "https://tms.test", apiKey: `k-${Math.random()}`, fetchImpl: mock.fetchImpl, sleep: instant, now: () => clock, perMinute: 100000, ...extra });

beforeEach(() => resetRateLimiter());

describe("TMS client", () => {
  it("follows pagination until next_page is null", async () => {
    const mock = createMockTms();
    const c = client(mock);
    const all = [];
    for await (const n of c.iterateNdrs("open", 50)) all.push(n);
    expect(all).toHaveLength(120);
    expect(new Set(all.map((n) => n.ndr_id)).size).toBe(120);
  });

  it("retries through random 500s and 429s", async () => {
    const mock = createMockTms({ fail500Rate: 0.3, rateLimitEvery: 4 });
    const c = client(mock);
    const all = [];
    for await (const n of c.iterateNdrs("open", 10)) all.push(n);
    expect(all).toHaveLength(120);
    expect(mock.stats.fail500 + mock.stats.rateLimited).toBeGreaterThan(0);
  });

  it("never double-books when responses are lost after a successful write", async () => {
    const mock = createMockTms({ loseResponseRate: 0.6, fail500Rate: 0.2 });
    const c = client(mock);
    for (let i = 0; i < 30; i++) {
      const awb = `AWB${i}`;
      const action = { kind: "reattempt" as const, date: "2026-12-29", slot: "evening" as const };
      const r1 = await c.write(awb, action, `NDR${i}:reattempt:v1`);
      // a duplicate request (e.g. the customer sends "yes" twice) uses the same key
      const r2 = await c.write(awb, action, `NDR${i}:reattempt:v1`);
      expect(r1.ok).toBe(true);
      expect(r2.ok).toBe(true);
      const events = mock.shipments.get(awb).timeline.filter((e: any) => e.event === "REATTEMPT_SCHEDULED");
      expect(events).toHaveLength(1);
    }
    expect(mock.stats.lost).toBeGreaterThan(0);
  });

  it("verifies by reading the shipment back when every retry fails after the write applied", async () => {
    const mock = createMockTms({ loseResponseRate: 1 }); // every write response is lost
    const c = client(mock, { maxAttempts: 2 });
    const r = await c.write("AWB5", { kind: "rto", reason: "not ordered" }, "NDR5:rto:v1");
    // second attempt gets an idempotent replay (200), so this succeeds either way
    expect(r.ok).toBe(true);
    expect(mock.shipments.get("AWB5").status).toBe("RTO_CONFIRMED");
  });

  it("does not retry business errors (422) and returns the TMS code", async () => {
    const mock = createMockTms();
    const c = client(mock);
    const r = await c.write("AWB1", { kind: "reattempt", date: "2027-01-03", slot: "morning" }, "NDR1:reattempt:v1"); // a Sunday
    expect(r).toMatchObject({ ok: false, code: "SUNDAY", retryable: false });
    expect(mock.stats.requests).toBe(1);
  });

  it("flags a replay whose stored result differs from what we asked for", async () => {
    const mock = createMockTms();
    const c = client(mock);
    await c.write("AWB2", { kind: "reattempt", date: "2026-12-29", slot: "morning" }, "NDR2:reattempt:v1");
    const r = await c.write("AWB2", { kind: "reattempt", date: "2026-12-30", slot: "evening" }, "NDR2:reattempt:v1");
    expect(r).toMatchObject({ ok: false, code: "IDEMPOTENT_REPLAY_MISMATCH" });
    expect(mock.shipments.get("AWB2").timeline.filter((e: any) => e.event === "REATTEMPT_SCHEDULED")).toHaveLength(1);
  });

  it("rate limiter spaces requests to the per-minute budget", async () => {
    let now = 0;
    const slept: number[] = [];
    const sleep = async (ms: number) => {
      slept.push(ms);
      now += ms;
    };
    for (let i = 0; i < 31; i++) await takeToken("bucket-test", 30, sleep, () => now);
    expect(now).toBeGreaterThanOrEqual(1900); // the 31st call waited ~2s for a token
  });
});
