# Discovery note: Dellivery NDR rescue pilot

## 1. Users
| User | Need |
|---|---|
| **COD customer** (north: Hinglish/Hindi, Tamil Nadu: Tamil, older UP/Bihar: Hindi script) | Fix a failed delivery in two or three messages, in their own language, without a call |
| **NDR desk agent** (40 people, Gurugram) | Stop cold-calling from a spreadsheet; see every chat; step in on the hard ones |
| **Ritu, Head of Last-Mile Ops** | Lower RTO, fewer brands leaving, a cost per rescue she can defend to finance (< ₹10) |
| **Karan, TMS engineer** | A client that respects 30 req/min, survives 500s and **never double-books** a courier |
| **Brands / Legal** | No promised refunds or discounts; no phone numbers or addresses in third-party AI logs; STOP is final |

## 2. Today's process
Courier marks NDR → it lands in a spreadsheet → agents call customers → about **35% are reached**, often after the shipment is already marked for return → outcome typed into the TMS by hand. Result: **31% RTO** on pilot brands, ₹150–200 lost per RTO.

## 3. What we built (scope)
- Pick up every NDR from the TMS (polling every 10 min plus webhook, deduped on `ndr_id`) and start a chat within minutes.
- One opening message per failure reason, in the customer's language and script.
- Collect a structured outcome: new slot (today to +3 days, no Sunday), corrected address (house no., landmark, pincode checked against the TMS), switch to prepaid (TMS payment link), or confirmed RTO. Always **read it back and wait for "yes"** before writing.
- Idempotent write-back to the TMS; full per-shipment timeline (messages, TMS calls, retries, writes).
- One reminder after 30 min of silence, then hand to the desk.
- Ops console: live list, filters, chat view, human takeover, ops write-back, metrics.
- Safety: masking before any LLM call and in logs, template-only replies, STOP → TMS opt-out and permanent block.

## 4. Non-scope (pilot)
Real WhatsApp Business API (needs Meta approval and templates; our web chat uses the same message model). Real phone calls (the in-browser voice call shows the flow; telephony is paid). Courier app changes. Refund or dispute handling. Languages beyond the four seen in the data. Payment collection itself (the TMS sends the link).

## 5. Success metrics
| Metric | Baseline | Pilot target (4 weeks) | How we measure |
|---|---|---|---|
| RTO rate, pilot brands | 31% | **< 24%** | TMS final status per AWB, pilot vs control brands |
| Re-attempt success | n/a | **> 70%** | delivered on the rescheduled attempt / re-attempts we booked |
| Contact rate within 30 min | ~35% reached, slowly | **> 95% contacted**, > 50% reply | `CONTACTED` and `CUSTOMER_REPLIED` events |
| Rescued % | n/a | tracked daily | outcomes reattempt / address / prepaid ÷ contacted |
| Median time to resolve | n/a | **< 2 h** | `resolved_at − created_at` |
| Cost per rescued shipment | n/a | **< ₹10** | (LLM tokens + messages) ÷ rescued. Eval estimate: **₹0.46** (LLM ₹0 on free tier; ₹0.115 per WhatsApp utility message) |
| Safety | n/a | **0** double bookings, **0** promises, **0** messages after STOP | timeline duplicates, template audit, opt-out log |

Agent quality before launch: **300/300** sample conversations correct (100%, 100% on safety cases) with rules only, plus 38 extra unseen phrasings in tests.

## 6. Risks and mitigations
| Risk | Mitigation |
|---|---|
| **Double-booking a courier** on retries or lost responses | One stable `Idempotency-Key` per NDR and action (`NDR…:reattempt:v1`); retry with the same key; read the shipment back if retries run out; flag a replay that doesn't match |
| TMS slow, 500s, 429s | Per-key token bucket (28/min), exponential backoff with jitter, honours `Retry-After`, bounded deadline |
| Wrong understanding (wrong date or slot) | Customer must confirm the read-back; the date rule is enforced in code and by the TMS; ops can override from the console |
| Customer gives a wrong pincode | Format check plus TMS serviceability check before writing; asks again for the pincode only |
| Hidden phrasings the rules miss | LLM fallback on masked text returns JSON intent only; anything still unclear asks a clarifying question |
| LLM promises something | Not possible: the LLM never writes customer-facing text, all replies are fixed templates |
| PII leaks to an AI provider | Names, phones, digits and address segments masked before any LLM call; logs masked; the TMS key is encrypted at rest |
| Abuse or spam | Polite close with the support contact, no write; one reminder only; STOP is permanent |
| Sunday or holiday confusion ("come tomorrow" on a Saturday) | The bot offers the next valid day and asks for a yes |
| Webhook drops events | Polling is the source of truth; the webhook only speeds it up |
