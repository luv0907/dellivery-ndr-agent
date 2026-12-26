import { json } from "@/lib/server/http";

export function GET() {
  return json({
    ok: true,
    evalHooks: process.env.EVAL_HOOKS_ENABLED === "true",
    database: process.env.DATABASE_URL ? "postgres" : "pglite (local)",
    llm: process.env.GEMINI_API_KEY ? "gemini" : process.env.GROQ_API_KEY ? "groq" : "rules only",
    tmsKeyConfigured: !!process.env.TMS_API_KEY,
  });
}
