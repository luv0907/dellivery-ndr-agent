import { errorResponse, json } from "@/lib/server/http";
import { getConversation, getMessages, markDelivered } from "@/lib/server/service";

/** Customer chat poll: new messages since `after`, typing state, and read receipts. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const conv = await getConversation(id);
    if (!conv) return json({ error: "not found" }, 404);
    await markDelivered(id, "customer");
    const after = Number(new URL(req.url).searchParams.get("after") ?? 0);
    const messages = await getMessages(id, 0);
    const typing = !!conv.agent_typing_until && Date.parse(conv.agent_typing_until) > Date.now();
    return json({
      conversation: {
        id: conv.id,
        brand: conv.brand,
        awb: conv.awb,
        lang: conv.lang,
        phase: conv.phase,
        agent_name: conv.phase === "human" ? conv.agent_name : null,
        customer_first_name: conv.ndr.customer.name.split(" ")[0],
        item: conv.ndr.items?.[0]?.name ?? "parcel",
      },
      // receipts can change on old messages, so return all with ids (small conversations)
      messages: messages.map((m) => ({ id: m.id, sender: m.sender, text: m.text, channel: m.channel, created_at: m.created_at, delivered_at: m.delivered_at, seen_at: m.seen_at })),
      newSince: messages.filter((m) => m.id > after).length,
      typing,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
