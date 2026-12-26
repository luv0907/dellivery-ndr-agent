import { cronAuthorized, errorResponse, json } from "@/lib/server/http";
import { runReminderSweep } from "@/lib/server/service";

export const maxDuration = 120;

async function handle(req: Request) {
  if (!cronAuthorized(req)) return json({ error: "unauthorized" }, 401);
  try {
    return json(await runReminderSweep());
  } catch (e) {
    return errorResponse(e);
  }
}
export const GET = handle;
export const POST = handle;
