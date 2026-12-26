import { errorResponse, json, readJson } from "@/lib/server/http";
import { markSeen } from "@/lib/server/service";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const { upTo } = await readJson<{ upTo?: number }>(req);
    await markSeen(id, "customer", Number(upTo ?? 0));
    return json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
