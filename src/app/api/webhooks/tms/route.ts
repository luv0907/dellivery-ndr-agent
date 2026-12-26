import { errorResponse, json, readJson } from "@/lib/server/http";
import { ingestWebhook } from "@/lib/server/service";
import type { Ndr } from "@/lib/tms/client";

export const maxDuration = 60;

/** TMS webhook (ndr.created). The webhook can drop events, so polling runs as well; both dedupe on ndr_id. */
export async function POST(req: Request) {
  try {
    const token = process.env.WEBHOOK_TOKEN;
    if (token && new URL(req.url).searchParams.get("token") !== token) return json({ error: "unauthorized" }, 401);
    const body = await readJson<{ event?: string; type?: string; data?: Ndr; ndr?: Ndr } & Partial<Ndr>>(req);
    const ndr = (body.data ?? body.ndr ?? (body.ndr_id ? body : null)) as Ndr | null;
    if (!ndr?.ndr_id) return json({ ignored: true });
    return json(await ingestWebhook(ndr));
  } catch (e) {
    return errorResponse(e);
  }
}
