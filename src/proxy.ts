import { NextResponse, type NextRequest } from "next/server";

/**
 * The ops console shows customer data, so it is behind HTTP Basic auth when CONSOLE_PASSWORD is set.
 * (Customer chat links and the eval hooks are not affected.)
 */
export function proxy(req: NextRequest) {
  const password = process.env.CONSOLE_PASSWORD;
  if (!password) return NextResponse.next();
  const header = req.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    const [, pass] = atob(header.slice(6)).split(":");
    if (pass === password) return NextResponse.next();
  }
  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Dellivery ops console"' },
  });
}

export const config = {
  matcher: ["/console/:path*", "/api/console/:path*", "/api/demo/:path*"],
};
