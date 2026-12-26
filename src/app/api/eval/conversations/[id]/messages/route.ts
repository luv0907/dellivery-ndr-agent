import { errorResponse, evalEnabled, json, readJson } from "@/lib/server/http";
import { customerMessage } from "@/lib/server/service";

export const maxDuration = 300;

/** Test hook: deliver one customer message; respond once the agent has finished acting (incl. TMS write-back). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!evalEnabled()) return json({ error: "eval hooks disabled (set EVAL_HOOKS_ENABLED=true)" }, 404);
  try {
    const { id } = await ctx.params;
    const body = await readJson<{ text?: string }>(req);
    if (typeof body.text !== "string") return json({ error: "text is required" }, 400);
    const r = await customerMessage(id, body.text, "chat");
    return json({ messages: r.messages.map((m) => ({ text: m.text })) });
  } catch (e) {
    return errorResponse(e);
  }
}
