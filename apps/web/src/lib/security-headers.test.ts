import { describe, expect, it } from "vitest";
import {
  API_CONTENT_SECURITY_POLICY,
  contentSecurityPolicy,
  createNonce,
  securityHeaders,
} from "./security-headers";

const asMap = (isProduction: boolean) =>
  Object.fromEntries(securityHeaders(isProduction).map((h) => [h.key, h.value]));
const scriptSrc = (csp: string) => csp.split("; ").find((d) => d.startsWith("script-src")) ?? "";

describe("securityHeaders", () => {
  it("forbids framing and MIME sniffing in every environment", () => {
    for (const headers of [asMap(true), asMap(false)]) {
      expect(headers["X-Frame-Options"]).toBe("DENY");
      expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    }
  });

  it("enables HSTS only in production and leaves the page CSP to the proxy", () => {
    expect(asMap(true)["Strict-Transport-Security"]).toMatch(/max-age=\d+/);
    expect(asMap(false)["Strict-Transport-Security"]).toBeUndefined();
    expect(asMap(true)["Content-Security-Policy"]).toBeUndefined();
  });
});

describe("contentSecurityPolicy", () => {
  it("runs scripts only by nonce with strict-dynamic, never unsafe-inline", () => {
    for (const isProduction of [true, false]) {
      const csp = contentSecurityPolicy("abc123+/==", isProduction);
      expect(scriptSrc(csp)).toContain("'nonce-abc123+/=='");
      expect(scriptSrc(csp)).toContain("'strict-dynamic'");
      expect(scriptSrc(csp)).not.toContain("'unsafe-inline'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain("form-action 'self'");
    }
  });

  it("only allows eval and websockets in development", () => {
    expect(contentSecurityPolicy("n", false)).toContain("'unsafe-eval'");
    expect(contentSecurityPolicy("n", false)).toContain("connect-src 'self' ws: wss:");
    expect(contentSecurityPolicy("n", true)).not.toContain("'unsafe-eval'");
    expect(contentSecurityPolicy("n", true)).toContain("connect-src 'self';");
  });

  it("allows nothing on API responses", () => {
    expect(API_CONTENT_SECURITY_POLICY).toContain("default-src 'none'");
    expect(API_CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'");
  });
});

describe("createNonce", () => {
  it("returns a fresh base64 value of 16 random bytes each time", () => {
    const a = createNonce();
    const b = createNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(a).not.toBe(b);
  });
});
