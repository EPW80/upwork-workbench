import { NextResponse } from "next/server";
import { appOrigin } from "@/lib/config";
import { finishOAuth } from "@/lib/mcp/session";

export async function GET(request: Request) {
  const url = new URL(request.url);
  try {
    await finishOAuth(url.searchParams);
    return NextResponse.redirect(`${appOrigin()}/?connected=1`);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Upwork sign-in failed.";
    return NextResponse.redirect(
      `${appOrigin()}/?auth_error=${encodeURIComponent(message)}`,
    );
  }
}
