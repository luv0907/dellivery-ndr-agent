import Link from "next/link";

const steps = [
  ["NDR feed", "Polls the TMS every 10 min (the webhook drops events) and also accepts webhooks. Both dedupe on ndr_id."],
  ["Agent", "Rule parser for English, Hindi, Hinglish and Tamil. An LLM is used only when the rules are unsure, and it only sees masked text."],
  ["Customer chat", "WhatsApp-style chat with seen ticks, typing indicator, quick replies and an in-browser voice call."],
  ["Write-back", "Retries, backoff, a 30/min rate limit and one stable Idempotency-Key per NDR and action, so nothing is ever booked twice."],
  ["Ops console", "Live list, filters, full timeline, human takeover, ops write-back and rescue metrics."],
];

export default function Home() {
  return (
    <main className="mx-auto max-w-5xl px-5 py-10">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-wa text-xl font-bold text-white">D</div>
        <div>
          <h1 className="text-2xl font-semibold">Dellivery NDR Rescue Agent</h1>
          <p className="text-sm text-gray-600">Reaches customers after a failed COD delivery, fixes the problem in their language and writes the result back to the TMS.</p>
        </div>
      </div>

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <Link href="/console" className="rounded-xl border bg-white p-5 shadow-sm transition hover:shadow-md">
          <div className="text-lg font-semibold">Ops console →</div>
          <p className="mt-1 text-sm text-gray-600">For the NDR desk: every conversation live, filters, timeline, take over a chat, and rescue metrics. Use <b>+ Test NDR</b> to create a fresh failed delivery and chat as the customer.</p>
        </Link>
        <div className="rounded-xl border bg-white p-5 shadow-sm">
          <div className="text-lg font-semibold">How to test it</div>
          <ol className="mt-1 list-decimal space-y-1 pl-4 text-sm text-gray-600">
            <li>Open the console, click <b>+ Test NDR</b>, pick a reason and a language.</li>
            <li>The customer chat opens in a new tab. Reply as the customer (try Hinglish, Tamil or STOP).</li>
            <li>Watch the console update live, open <b>TMS state</b> to see the write-back.</li>
          </ol>
        </div>
      </div>

      <h2 className="mt-10 text-lg font-semibold">How it works</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-5">
        {steps.map(([title, body], i) => (
          <div key={title} className="rounded-lg border bg-white p-3 text-sm">
            <div className="text-xs font-semibold text-wa">Step {i + 1}</div>
            <div className="font-medium">{title}</div>
            <p className="mt-1 text-gray-600">{body}</p>
          </div>
        ))}
      </div>

      <h2 className="mt-10 text-lg font-semibold">Safety rules built in</h2>
      <ul className="mt-2 grid gap-2 text-sm text-gray-700 sm:grid-cols-2">
        <li className="rounded-lg border bg-white p-3">🔒 Phone numbers, names and addresses are masked before any LLM call and in logs.</li>
        <li className="rounded-lg border bg-white p-3">🚫 Replies come from fixed templates, so the bot cannot promise refunds, discounts or free delivery.</li>
        <li className="rounded-lg border bg-white p-3">✋ STOP calls the TMS opt-out and blocks every later message, including reminders and ops sends.</li>
        <li className="rounded-lg border bg-white p-3">📅 Re-attempts only today to 3 days ahead (IST), never on Sunday. The customer confirms before anything is written.</li>
      </ul>

      <h2 className="mt-10 text-lg font-semibold">API</h2>
      <div className="mt-2 overflow-x-auto rounded-lg border bg-white p-3 font-mono text-xs leading-6 text-gray-700">
        <div>POST /api/eval/conversations {"{awb, tms_api_key}"} → {"{conversation_id, messages:[{text}]}"}</div>
        <div>POST /api/eval/conversations/:id/messages {"{text}"} → {"{messages:[{text}]}"}</div>
        <div>POST /api/webhooks/tms · GET /api/cron/poll · GET /api/health</div>
      </div>
    </main>
  );
}
