import { errorResponse, json } from "@/lib/server/http";
import { setCustomerTyping } from "@/lib/server/service";

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    await setCustomerTyping(id);
    return json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
