// @vitest-environment node
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, proxy } from "./proxy";

const nonceOf = (csp: string | null) => /'nonce-([^']+)'/.exec(csp ?? "")?.[1];

describe("proxy CSP", () => {
  it("sends a fresh nonce CSP and forwards the same nonce to Next on the request", () => {
    const first = proxy(new NextRequest("http://localhost:3000/sign-in"));
    const second = proxy(new NextRequest("http://localhost:3000/sign-in"));
    const csp = first.headers.get("content-security-policy");
    const nonce = nonceOf(csp);
    expect(nonce).toBeTruthy();
    expect(nonceOf(second.headers.get("content-security-policy"))).not.toBe(nonce);
    // NextResponse.next({ request: { headers } }) carries overridden request headers this way.
    expect(first.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
    expect(first.headers.get("x-middleware-request-content-security-policy")).toBe(csp);
  });

  it("puts the CSP on redirects too", () => {
    const response = proxy(new NextRequest("http://localhost:3000/inbox"));
    expect(response.status).toBe(307);
    expect(response.headers.get("content-security-policy")).toContain("'strict-dynamic'");
  });

  it("forwards the nonce to the not-found rewrite", () => {
    const response = proxy(
      new NextRequest("http://localhost:3000/inbox/bogus", {
        headers: { cookie: "better-auth.session_token=anything" },
      }),
    );
    expect(response.status).toBe(404);
    const nonce = nonceOf(response.headers.get("content-security-policy"));
    expect(nonce).toBeTruthy();
    expect(response.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
  });
});

describe("proxy matcher", () => {
  const matches = (url: string) => unstable_doesMiddlewareMatch({ config, url });

  it("runs on dotted page paths, so they get the CSP and the route guard", () => {
    for (const url of ["/foo.php", "/thread/x.y", "/inbox/x.y", "/sign-in", "/inbox"]) {
      expect(matches(url), url).toBe(true);
    }
  });

  it("runs on page paths that only start with api", () => {
    for (const url of ["/apple", "/api-keys", "/apiary"]) {
      expect(matches(url), url).toBe(true);
    }
  });

  it("skips API routes and Next's static files", () => {
    for (const url of [
      "/api/auth/get-session",
      "/api",
      "/_next/static/x.js",
      "/_next/static/chunks/a.js",
      "/_next/image",
      "/favicon.ico",
    ]) {
      expect(matches(url), url).toBe(false);
    }
  });

  it("puts a nonce CSP on dotted paths, also when it redirects", () => {
    for (const url of ["/foo.php", "/thread/x.y"]) {
      const response = proxy(new NextRequest(`http://localhost:3000${url}`));
      expect(response.status).toBe(307);
      expect(nonceOf(response.headers.get("content-security-policy"))).toBeTruthy();
    }
  });
});
