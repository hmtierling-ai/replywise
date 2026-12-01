import { describe, expect, it, vi } from "vitest";
import { SHARED_LOGIN_BUCKET_WARNING, warnIfSharedLoginBucket } from "./request-context";

describe("warnIfSharedLoginBucket", () => {
  const logger = () => ({ warn: vi.fn() });

  it("warns once in production when CLIENT_IP_HEADER is unset", () => {
    const log = logger();
    warnIfSharedLoginBucket({ NODE_ENV: "production", CLIENT_IP_HEADER: undefined }, log);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledWith(SHARED_LOGIN_BUCKET_WARNING);
    expect(SHARED_LOGIN_BUCKET_WARNING).toContain("one shared bucket");
    expect(SHARED_LOGIN_BUCKET_WARNING).toContain("set CLIENT_IP_HEADER");
  });

  it("stays quiet when the header is set or outside production", () => {
    const log = logger();
    warnIfSharedLoginBucket({ NODE_ENV: "production", CLIENT_IP_HEADER: "x-real-ip" }, log);
    warnIfSharedLoginBucket({ NODE_ENV: "development", CLIENT_IP_HEADER: undefined }, log);
    warnIfSharedLoginBucket({ NODE_ENV: "test", CLIENT_IP_HEADER: undefined }, log);
    expect(log.warn).not.toHaveBeenCalled();
  });
});
