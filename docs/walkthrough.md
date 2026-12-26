# Walkthrough prep (20 minutes)

## Suggested flow
1. **Problem in one line** (1 min): 18% of COD orders fail first time; each RTO costs ₹150–200; the desk reaches only 35%.
2. **Live demo** (8 min):
   - Console → **+ Test NDR** (Address issue, Tamil) → the customer chat opens.
   - Send an address with a 5-digit pincode → the bot rejects it → send the correct one → "ஆம்" → done.
   - Console: the chat appears live with seen ticks; open **Timeline** (TMS write sent → OK) and **TMS state** (address updated).
   - New NDR in Hinglish: "kal shaam aa jao" → if tomorrow is Sunday the bot offers Monday → "haan" → booked.
   - Type **STOP** → opt-out in the TMS; the console blocks takeover.
   - Take over another chat, reply as a human, hand back.
   - Optional: the 📞 button for a voice call in Chrome.
3. **Architecture** (4 min): TMS client (rate limit, retries, idempotency key per NDR and action, read-back), agent (rules → masked LLM fallback → validate → confirm → write → template reply), Postgres timeline, console.
4. **Evidence** (2 min): `npm run eval` → 300/300; `npm test` → 50 tests incl. lost-response and double-booking tests; `scripts/live-check.mts` against the real sandbox.
5. **Q&A** (5 min).

## Role-play: explaining a wrong reschedule to Ritu (ops head)
> "Ritu, yesterday one shipment, AWB …, was rescheduled for Tuesday evening, but the customer meant Tuesday morning. I'll tell you what happened, the impact, what we did and what changes.
> **What happened:** the customer wrote 'kal subah nahi, shaam ko'. The rule parser saw 'subah' before 'shaam' and proposed morning. The bot read it back and the customer replied 'ok' without reading closely, so we wrote morning.
> **Impact:** one courier visit at the wrong time. No double booking: the timeline shows exactly one REATTEMPT_SCHEDULED, and we can prove it.
> **What we did:** your desk corrected it from the console (logged as an ops override, new idempotency key, visible in the timeline), and the customer got the right slot.
> **What changes:** we added negation handling ('X nahi, Y'), this conversation is now a test case, and for low-confidence parses the confirmation message now spells the slot out with times, '4–8 PM', which it already does. We're also tracking 'corrected after booking' as a weekly metric, so you'll see if it ever creeps up."

Principles: own it, give the facts from the timeline, quantify the impact, show the fix and the guardrail, offer the metric.

## Scoping trade-offs (why we did / didn't)
- **Templates instead of LLM-written replies**: less "chatty", but zero risk of promising discounts and identical behaviour every time, which brands care about. The LLM is used only to understand, never to speak.
- **Rules first, LLM second**: the sample data is very regular, so rules give 100% at ₹0 and ~0 ms; the LLM covers the long tail. Cost per rescue stays well under ₹10.
- **Web chat, not real WhatsApp**: WhatsApp needs Meta business verification and template approval (days). The data model (messages, receipts, templates) maps 1:1 to it.
- **Polling plus webhook**: Karan said the webhook drops events.
- **Idempotency key per NDR and action, not per request**: a re-attempt can be booked once per NDR by the bot; humans can override deliberately (version bump).
- **Confirm before every write**: one extra message, but it prevents most wrong writes.
- **No auto re-attempt after an address fix**: the gold data and brief treat them as separate outcomes; easy to add per brand.
- **Free stack**: Vercel Hobby, Neon free, Gemini free tier, GitHub Actions cron.

## Week 1 of a real rollout: what I'd measure
1. **Contact and reply rate** by reason and language (are Tamil openers working?).
2. **Rescued %** and **RTO rate** of pilot brands vs a control group (the business metric).
3. **Re-attempt success**: did the courier actually deliver on the booked slot?
4. **Wrong-outcome rate**: ops overrides and corrections after booking, reviewed daily (target < 1%).
5. **Safety counters**: duplicate TMS events (must be 0), messages after STOP (0), escalations from abuse.
6. **TMS health**: 429/500 rates, retry counts, p95 write latency, read-back verifications.
7. **Unclear-message rate** and LLM fallback rate → new rules and test cases every day.
8. **Cost per rescue** (LLM + messaging) vs the ₹10 budget.
9. **Desk load**: hand-offs per agent per hour; time from hand-off to human reply.
