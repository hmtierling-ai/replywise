import { describe, expect, it } from "vitest";
import { betterAuthIpHeaders, clientIp, requestContext } from "./request-context";

describe("clientIp", () => {
  it("reads only the configured header and never x-forwarded-for", () => {
    const h = new Headers({ "x-forwarded-for": "6.6.6.6", "x-real-ip": " 1.2.3.4 " });
    expect(clientIp(h, "x-real-ip")).toBe("1.2.3.4");
    expect(clientIp(h, undefined)).toBeNull();
    expect(clientIp(new Headers({ "x-forwarded-for": "6.6.6.6" }), "x-real-ip")).toBeNull();
  });

  it("refuses a list of addresses (a proxy that appended instead of overwriting)", () => {
    expect(clientIp(new Headers({ "x-real-ip": "1.2.3.4, 5.6.7.8" }), "x-real-ip")).toBeNull();
  });

  it("caps the value at 64 characters", () => {
    expect(clientIp(new Headers({ "x-real-ip": "a".repeat(500) }), "x-real-ip")).toHaveLength(64);
  });
});

describe("requestContext", () => {
  it("combines the trusted IP and a capped user agent", () => {
    const h = new Headers({ "x-real-ip": "1.2.3.4", "user-agent": "u".repeat(400) });
    const context = requestContext(h, "x-real-ip");
    expect(context.ip).toBe("1.2.3.4");
    expect(context.userAgent).toHaveLength(300);
    expect(requestContext(h, undefined).ip).toBeNull();
  });
});

describe("betterAuthIpHeaders", () => {
  it("passes only the configured header, and none at all when unset", () => {
    expect(betterAuthIpHeaders("x-real-ip")).toEqual(["x-real-ip"]);
    expect(betterAuthIpHeaders(undefined)).toEqual([]);
  });
});
