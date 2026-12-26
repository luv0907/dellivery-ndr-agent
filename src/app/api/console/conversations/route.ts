import { errorResponse, json } from "@/lib/server/http";
import { listConversations, metrics } from "@/lib/server/service";

export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams;
    const f = {
      phase: sp.get("phase") || undefined,
      reason: sp.get("reason") || undefined,
      lang: sp.get("lang") || undefined,
      brand: sp.get("brand") || undefined,
      q: sp.get("q") || undefined,
    };
    const [rows, m] = await Promise.all([listConversations(f), metrics()]);
    return json({ conversations: rows, metrics: m });
  } catch (e) {
    return errorResponse(e);
  }
}
