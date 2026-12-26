import { errorResponse, json } from "@/lib/server/http";
import { getConversation, getEvents, getMessages, getTmsShipment, markDelivered } from "@/lib/server/service";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const conv = await getConversation(id);
    if (!conv) return json({ error: "not found" }, 404);
    await markDelivered(id, "ops");
    const withTms = new URL(req.url).searchParams.get("tms") === "1";
    const [messages, events, shipment] = await Promise.all([getMessages(id), getEvents(id), withTms ? getTmsShipment(conv) : null]);
    const { tms_key_enc: _k, ...safe } = conv;
    void _k;
    return json({
      conversation: safe,
      messages,
      events,
      shipment,
      customerTyping: !!conv.customer_typing_at && Date.now() - Date.parse(conv.customer_typing_at) < 6000,
      agentTyping: !!conv.agent_typing_until && Date.parse(conv.agent_typing_until) > Date.now(),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
