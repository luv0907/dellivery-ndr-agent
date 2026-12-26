/** Small helpers for route handlers. */
export function json(data: unknown, status = 200) {
  return Response.json(data, { status });
}

export function errorResponse(e: unknown) {
  const err = e as { status?: number; message?: string };
  const status = typeof err.status === "number" ? err.status : 500;
  if (status >= 500) console.error("[error]", err.message);
  return json({ error: err.message ?? "internal error" }, status);
}

export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw Object.assign(new Error("invalid JSON body"), { status: 400 });
  }
}

export function evalEnabled() {
  return process.env.EVAL_HOOKS_ENABLED === "true";
}

/** Cron endpoints accept Vercel/GitHub cron calls with `Authorization: Bearer $CRON_SECRET`. */
export function cronAuthorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  return req.headers.get("authorization") === `Bearer ${secret}`;
}
