import { errorResponse, json } from "@/lib/server/http";
import { metrics } from "@/lib/server/service";

export async function GET() {
  try {
    return json(await metrics());
  } catch (e) {
    return errorResponse(e);
  }
}
