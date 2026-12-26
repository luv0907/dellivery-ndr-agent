import { errorResponse, json, readJson } from "@/lib/server/http";
import { startConversation, TMS_BASE_URL } from "@/lib/server/service";
import { TmsClient, type Ndr } from "@/lib/tms/client";

export const maxDuration = 120;

const REASONS = ["CUSTOMER_NOT_REACHABLE", "ADDRESS_ISSUE", "FUTURE_DELIVERY_REQUESTED", "CUSTOMER_REFUSED", "COD_NOT_READY"];

/** Demo: create a fresh NDR in the TMS sandbox (POST /v1/sandbox/ndr) and start a chat for it. */
export async function POST(req: Request) {
  try {
    const apiKey = process.env.TMS_API_KEY;
    if (!apiKey) return json({ error: "TMS_API_KEY is not configured on the server" }, 500);
    const body = await readJson<{ reason_code?: string; language?: string; customer_name?: string }>(req);
    const reason_code = REASONS.includes(String(body.reason_code)) ? body.reason_code : "CUSTOMER_NOT_REACHABLE";
    const language = ["en", "hi", "ta", "hinglish"].includes(String(body.language)) ? body.language : "en";
    const tms = new TmsClient({ baseUrl: TMS_BASE_URL, apiKey });
    const { data: ndr } = await tms.request<Ndr>("POST", "/v1/sandbox/ndr", {
      reason_code,
      language: language === "hinglish" ? "hi" : language,
      customer_name: String(body.customer_name || "Demo Customer").slice(0, 40),
    });
    if (language === "hinglish") ndr.customer.preferred_language = "hinglish";
    const r = await startConversation({ ndr, apiKey, storeKey: false, source: "demo" });
    return json({ conversation_id: r.id, awb: ndr.awb });
  } catch (e) {
    return errorResponse(e);
  }
}
