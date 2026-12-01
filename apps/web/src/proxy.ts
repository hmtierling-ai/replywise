import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";
import { routeDecision } from "@/lib/route-guard";
import { contentSecurityPolicy, createNonce } from "@/lib/security-headers";

export function proxy(request: NextRequest) {
  const nonce = createNonce();
  const csp = contentSecurityPolicy(nonce, process.env.NODE_ENV === "production");
  // Next.js reads the nonce from the request's CSP header and puts it on its own scripts;
  // x-nonce is for our components (the theme script). See the Next.js CSP guide.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const decision = routeDecision(request.nextUrl.pathname, getSessionCookie(request) !== null);
  let response: NextResponse;
  switch (decision.type) {
    case "redirect":
      response = NextResponse.redirect(new URL(decision.to, request.url));
      break;
    case "notFound":
      response = NextResponse.rewrite(new URL("/not-found-page", request.url), {
        status: 404,
        request: { headers: requestHeaders },
      });
      break;
    default:
      response = NextResponse.next({ request: { headers: requestHeaders } });
  }
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  // Everything except API routes, Next's static files and the favicon (the Next CSP guide's
  // matcher, with `api/|api$` so pages like /api-keys are not skipped). Dotted paths such as
  // /foo.php still get the CSP and the route guard.
  matcher: ["/((?!api/|api$|_next/static|_next/image|favicon\\.ico).*)"],
};
