import { errorResponse, evalEnabled, json, readJson } from "@/lib/server/http";
import { startFromAwb } from "@/lib/server/service";

export const maxDuration = 300;

/** Test hook: start the conversation for this shipment's NDR, read from the TMS sandbox with the given key. */
export async function POST(req: Request) {
  if (!evalEnabled()) return json({ error: "eval hooks disabled (set EVAL_HOOKS_ENABLED=true)" }, 404);
  try {
    const body = await readJson<{ awb?: string; tms_api_key?: string }>(req);
    if (!body.awb || !body.tms_api_key) return json({ error: "awb and tms_api_key are required" }, 400);
    const { id, messages } = await startFromAwb(body.awb.trim(), body.tms_api_key.trim(), "eval");
    return json({ conversation_id: id, messages: messages.map((m) => ({ text: m.text })) });
  } catch (e) {
    return errorResponse(e);
  }
}
