import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

/** Exact-case only — Next.js config redirects treat ia/IA as the same path. */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === "/guides/ia" || pathname === "/guides/ia/") {
    const url = request.nextUrl.clone();
    url.pathname = "/guides/IA";
    return NextResponse.redirect(url, 301);
  }
  if (pathname === "/arkanoid" || pathname === "/arkanoid/") {
    const url = request.nextUrl.clone();
    url.pathname = "/ARKANOID";
    return NextResponse.redirect(url, 301);
  }
  if (
    pathname === "/ark" ||
    pathname === "/ark/" ||
    pathname === "/ARK" ||
    pathname === "/ARK/"
  ) {
    const url = request.nextUrl.clone();
    url.pathname = "/ARKANOID";
    return NextResponse.rewrite(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/guides/ia",
    "/guides/ia/",
    "/arkanoid",
    "/arkanoid/",
    "/ark",
    "/ark/",
    "/ARK",
    "/ARK/",
  ],
};