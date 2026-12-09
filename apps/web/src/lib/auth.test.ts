import { beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({
  ALLOW_SIGNUP: true,
  NODE_ENV: "test",
  APP_URL: "http://localhost:3000",
  BETTER_AUTH_SECRET: "x".repeat(32),
  GOOGLE_CLIENT_ID: "google-id",
  GOOGLE_CLIENT_SECRET: "google-secret",
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("./env", () => ({ getEnv: () => env }));
vi.mock("./db", () => ({ getDb: () => ({}) }));
vi.mock("./logger", () => ({ getLogger: () => ({ warn: vi.fn(), info: vi.fn() }) }));

async function freshAuth() {
  vi.resetModules();
  const { getAuth } = await import("./auth");
  return getAuth().options;
}

beforeEach(() => {
  env.ALLOW_SIGNUP = true;
});

describe("getAuth sign-up wiring", () => {
  it("disables sign-up for email and Google when ALLOW_SIGNUP is false", async () => {
    env.ALLOW_SIGNUP = false;
    const options = await freshAuth();
    expect(options.emailAndPassword?.disableSignUp).toBe(true);
    expect(options.socialProviders?.google?.disableSignUp).toBe(true);
  });

  it("leaves sign-up enabled when ALLOW_SIGNUP is true", async () => {
    const options = await freshAuth();
    expect(options.emailAndPassword?.disableSignUp).toBeFalsy();
    expect(options.socialProviders?.google?.disableSignUp).toBeFalsy();
  });
});
