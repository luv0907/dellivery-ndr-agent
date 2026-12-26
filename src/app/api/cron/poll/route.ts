import { cronAuthorized, errorResponse, json } from "@/lib/server/http";
import { pollNdrs, runReminderSweep } from "@/lib/server/service";

export const maxDuration = 300;

async function handle(req: Request) {
  if (!cronAuthorized(req)) return json({ error: "unauthorized" }, 401);
  try {
    const poll = await pollNdrs();
    const reminders = await runReminderSweep();
    return json({ poll, reminders });
  } catch (e) {
    return errorResponse(e);
  }
}
export const GET = handle;
export const POST = handle;
