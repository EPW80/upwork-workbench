import { NextResponse, type NextRequest } from "next/server";
import { loopbackRejection } from "@/lib/security/loopback";

// Next.js 16 renamed Middleware to Proxy. Every desk API route sits behind the
// same loopback Host/Origin guard as /api/mcp, so a page on the public web
// cannot reach the local Upwork session through a browser or DNS rebinding.
export async function proxy(request: NextRequest) {
  const denied = loopbackRejection(request, {
    allowNullOrigin: request.nextUrl.pathname === "/api/oauth/callback",
  });
  if (denied) {
    const body = await denied.text();
    return new NextResponse(body, {
      status: denied.status,
      headers: {
        "content-type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/api/:path*"],
};
