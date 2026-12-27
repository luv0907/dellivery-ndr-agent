# Dellivery NDR Rescue Agent

An AI-first agent that reaches cash-on-delivery customers after a failed delivery (NDR), fixes the problem on a WhatsApp-style chat **in their language** (English, Hindi, Hinglish, Tamil), and **writes the outcome back to the TMS**, safely and without double-booking couriers.

- **Live app:** https://dellivery-ndr-agent-chi.vercel.app · Ops console: [/console](https://dellivery-ndr-agent-chi.vercel.app/console) · Health: [/api/health](https://dellivery-ndr-agent-chi.vercel.app/api/health)
- **Docs:** [Discovery note](docs/discovery.md) · [Walkthrough prep](docs/walkthrough.md)

```
TMS NDR feed ──poll every 10 min + webhook──► Orchestrator ──► Agent (rules → masked LLM fallback → validate → confirm)
     ▲                                             │                      │
     └──────── idempotent write-back ◄─────────────┘                      ▼
                                               Postgres timeline ◄── Customer web chat (ticks · typing · voice)
                                                     │
                                                     └──► Ops console (live list, filters, takeover, metrics)
```

## Results

| Check | Result |
|---|---|
| Eval harness, 300 sample conversations (`npm run eval`) | **300/300 = 100%** (rules only, 0 LLM calls); safety cases 100% |
| By language | en 94/94 · hinglish 88/88 · hi 69/69 · ta 49/49 |
| Unit and integration tests (`npm test`) | **53 passing**: 38+ unseen phrasings, lost responses, 500s/429s, pagination, double-booking, reminders, takeover |
| Live check against the real TMS sandbox (`scripts/live-check.mts`) | 7/7 scenarios (reattempt, bad-then-good pincode, prepaid, RTO, STOP, discount, abuse); no duplicate TMS events |
| Cost per rescued shipment | **≈ ₹0.46** (LLM ₹0 on the free tier; ~4 WhatsApp utility messages at ₹0.115) vs the ₹10 budget |

## Requirement map

| Req | Where |
|---|---|
| M1 Discovery | [`docs/discovery.md`](docs/discovery.md) |
| M2 TMS client: retries/backoff, rate limit, pagination, idempotency | [`src/lib/tms/client.ts`](src/lib/tms/client.ts), tests in [`tests/tms.test.ts`](tests/tms.test.ts) |
| M3 Conversation agent | [`src/lib/agent/`](src/lib/agent): `parser.ts` (4 languages), `agent.ts` (state machine), `templates.ts` (replies in native script), `dates.ts` (IST window, no Sundays) |
| M4 Write-back and timeline | [`src/lib/server/service.ts`](src/lib/server/service.ts): `writes` ledger + `events` timeline (every message, TMS call, retry, write) |
| M5 Ops console | [`src/app/console/page.tsx`](src/app/console/page.tsx): live list, filters, chat view, takeover, ops write-back, metrics |
| M6 Safety | [`src/lib/agent/mask.ts`](src/lib/agent/mask.ts) (PII masking), template-only replies, STOP → TMS opt-out + permanent block |
| G1 Eval harness and ₹ cost | [`src/lib/agent/eval.ts`](src/lib/agent/eval.ts), [`scripts/eval.mts`](scripts/eval.mts) |
| G2 Brand config | [`src/lib/agent/brands.ts`](src/lib/agent/brands.ts) (tone, allowed actions, languages) |
| Bonus | Pincode serviceability check; replies in Tamil and Hindi script; in-browser **voice call** (Web Speech API) |

## Test hooks (kept exactly as specified)

Enabled with `EVAL_HOOKS_ENABLED=true`.

```
POST /api/eval/conversations              {"awb","tms_api_key"}  → {"conversation_id","messages":[{"text"}]}
POST /api/eval/conversations/{id}/messages {"text"}              → {"messages":[{"text"}]}   (returns after any TMS write-back)
```

## How the important parts work

**No double reschedules, even when the TMS loses a response.** Every write uses one stable `Idempotency-Key` per NDR and action (`<ndr_id>:reattempt:v1`). The key is saved before the call. On a timeout, 5xx or 429 we retry with the same key, and the TMS replays the stored result (`idempotent-replay: true`). If retries run out, we `GET /v1/shipments/{awb}` and check whether the write landed. A replay whose stored result differs from what we asked for is flagged, not overwritten. Only a deliberate ops override bumps the version.

**Rate limits and flakiness.** A per-key token bucket (28/min, under the 30/min limit), exponential backoff with jitter, `Retry-After` honoured, a bounded deadline, and 4xx errors not retried. `SUNDAY`, `BAD_DATE` and `NOT_SERVICEABLE` go back into the conversation, so the customer is asked again.

**The LLM understands, code decides, templates speak.** A local rule parser handles the four languages (scripts, Hinglish markers, kal/parso/நாளை மறுநாள், subah/शाम/மாலை, landmarks such as "ke paas", "के पास", "அருகில்", pincodes, negation like "subah nahi, shaam"). Only when it is unsure does a free LLM (Gemini, or Groq as backup) classify **masked** text into JSON. Code validates (date window, Sunday, pincode API, brand rules), the customer confirms, and then we write. Replies are fixed templates, so the bot cannot promise refunds, discounts or free delivery.

**Customer experience.** Seen ticks (✓ / ✓✓ / blue ✓✓), "typing…" indicators both ways, quick-reply chips in the customer's language, a human-takeover banner, a payment link shown in chat, and a 📞 in-browser voice call (speech-to-text → same agent → text-to-speech in en-IN/hi-IN/ta-IN). Every spoken turn is saved as chat.

## Run locally

```bash
npm install
cp .env.example .env.local      # set TMS_API_KEY (create one: POST /v1/sandbox/tenants) and EVAL_HOOKS_ENABLED=true
npm run dev                     # http://localhost:3000; no DATABASE_URL needed locally (embedded PGlite)
npm test                        # unit + integration tests
npm run eval                    # 300-conversation eval harness (add --llm to use the LLM fallback)
npx tsx scripts/live-check.mts http://localhost:3000   # end-to-end against the real TMS sandbox
```

## Deploy (all free)

1. Push this repo to GitHub (public).
2. On **Vercel** (Hobby), import the repo. In *Storage*, add **Neon Postgres** (free); it sets `DATABASE_URL`.
3. Set env vars: `TMS_API_KEY`, `APP_SECRET`, `EVAL_HOOKS_ENABLED=true`, `GEMINI_API_KEY` (free from Google AI Studio), `CONSOLE_PASSWORD`, `CRON_SECRET`.
4. In GitHub repo secrets, set `APP_URL` (your Vercel URL) and `CRON_SECRET`. The workflow `.github/workflows/cron.yml` polls the NDR feed and sends due reminders every 10 minutes.
5. Optional: register the webhook: `POST /v1/webhooks {"url":"https://<app>/api/webhooks/tms"}`.

## Known limits (honest)
- The customer channel is a web chat, not the real WhatsApp API (needs Meta approval). The voice call runs in the browser (Chrome/Edge), not over telephony.
- The per-conversation lock is per server instance. Cross-instance races are still safe because writes are idempotent, but a duplicate reply message is possible in a rare race.
- The rule parser is tuned to the four languages in the data; other languages fall back to the LLM or a clarifying question.
- "Come tomorrow" on a Saturday is answered with Monday (the TMS rejects Sundays), so the date differs from a naive "+1 day".
