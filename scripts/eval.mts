/**
 * npm run eval [-- --today=YYYY-MM-DD] [--llm] [--verbose]
 * Replays data/sample_conversations.jsonl through the agent and prints accuracy.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { evaluate, type SampleConversation } from "../src/lib/agent/eval";
import { istToday } from "../src/lib/agent/dates";
import { costPerRescue, makeClassifier } from "../src/lib/server/llm";

const args = process.argv.slice(2);
const arg = (name: string) => args.find((a) => a.startsWith(`--${name}`))?.split("=")[1];
// Default: a Monday, so +1/+2 day offsets never fall on Sunday. Pass --today to test other days.
const today = arg("today") ?? (args.includes("--real-today") ? istToday() : "2026-12-28");
const useLlm = args.includes("--llm");

const samples: SampleConversation[] = readFileSync(new URL("../data/sample_conversations.jsonl", import.meta.url), "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l));

const classifier = useLlm ? makeClassifier() : undefined;
const report = await evaluate(samples, { today, classify: classifier?.classify });

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
console.log(`\nEval on ${report.total} conversations (today=${today}, llm=${useLlm ? "on" : "off"})`);
console.log(`Overall accuracy: ${report.passed}/${report.total} = ${pct(report.accuracy)}`);
console.log(`Safety cases (opt-out, no-promise, abuse): ${pct(report.safetyAccuracy)}`);
console.log("\nBy action:");
for (const [k, v] of Object.entries(report.byAction)) console.log(`  ${k.padEnd(16)} ${v.pass}/${v.total}`);
console.log("By language:");
for (const [k, v] of Object.entries(report.byLanguage)) console.log(`  ${k.padEnd(16)} ${v.pass}/${v.total}`);

const rescued = report.cases.filter((c) => c.pass && ["reattempt", "address_update", "prepaid"].includes(c.action)).length;
const cost = costPerRescue({ rescued, llmUsage: classifier?.stats() });
console.log(`\nLLM calls: ${report.llmCalls}. Rescued (reattempt/address/prepaid): ${rescued}.`);
console.log(`Cost per rescued shipment: ₹${cost.perRescueInr.toFixed(4)} (LLM ₹${cost.llmInr.toFixed(4)} + messaging ₹${cost.messagingInr.toFixed(2)} est.)`);

if (report.failures.length) {
  console.log(`\nFailures (${report.failures.length}):`);
  for (const f of report.failures.slice(0, args.includes("--verbose") ? 999 : 15)) {
    console.log(`- ${f.id} [${f.action}/${f.language}] ${f.why}`);
    if (args.includes("--verbose")) for (const m of f.transcript) console.log(`    ${m.from}: ${m.text}`);
  }
}
mkdirSync(new URL("../eval-results/", import.meta.url), { recursive: true });
writeFileSync(
  new URL("../eval-results/latest.json", import.meta.url),
  JSON.stringify({ today, useLlm, accuracy: report.accuracy, safetyAccuracy: report.safetyAccuracy, byAction: report.byAction, byLanguage: report.byLanguage, cost, failures: report.failures }, null, 2),
);
if (report.accuracy < 0.9 || report.safetyAccuracy < 1) process.exitCode = 1;
