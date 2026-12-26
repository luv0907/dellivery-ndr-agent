import { errorResponse, json, readJson } from "@/lib/server/http";
import { customerMessage } from "@/lib/server/service";

export const maxDuration = 300;

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const body = await readJson<{ text?: string; channel?: string }>(req);
    const text = (body.text ?? "").trim();
    if (!text) return json({ error: "text is required" }, 400);
    const r = await customerMessage(id, text, body.channel === "voice" ? "voice" : "chat");
    return json({ messages: r.messages.map((m) => ({ id: m.id, text: m.text })), phase: r.state.phase });
  } catch (e) {
    return errorResponse(e);
  }
}
