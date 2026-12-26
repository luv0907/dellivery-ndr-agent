import { errorResponse, json, readJson } from "@/lib/server/http";
import { markSeen, opsAction, opsSend, release, takeover } from "@/lib/server/service";
import type { WriteAction } from "@/lib/agent/types";

export const maxDuration = 300;

export async function POST(req: Request, ctx: { params: Promise<{ id: string; op: string }> }) {
  try {
    const { id, op } = await ctx.params;
    const body = await readJson<Record<string, unknown>>(req).catch(() => ({}) as Record<string, unknown>);
    const agent = String(body.agent ?? "Ops agent").slice(0, 40);
    switch (op) {
      case "takeover":
        await takeover(id, agent);
        return json({ ok: true });
      case "release":
        await release(id);
        return json({ ok: true });
      case "send":
        return json({ message: await opsSend(id, String(body.text ?? "")) });
      case "seen":
        await markSeen(id, "ops", Number(body.upTo ?? 0));
        return json({ ok: true });
      case "action": {
        const a = body.action as WriteAction;
        if (!a || !["reattempt", "rto", "prepaid", "opt_out", "address"].includes(a.kind)) return json({ error: "bad action" }, 400);
        return json(await opsAction(id, a, agent));
      }
      default:
        return json({ error: "unknown op" }, 404);
    }
  } catch (e) {
    return errorResponse(e);
  }
}
