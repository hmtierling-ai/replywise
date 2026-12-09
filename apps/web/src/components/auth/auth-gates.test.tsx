import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ ALLOW_SIGNUP: true }));
vi.mock("@/lib/env", () => ({ getEnv: () => env }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/auth-client", () => ({ authClient: {} }));

import { SignInGate, SignUpGate } from "./auth-gates";

beforeEach(() => {
  env.ALLOW_SIGNUP = true;
});

describe("SignUpGate", () => {
  it("shows the form when sign-up is open", async () => {
    render(await SignUpGate());
    expect(screen.getByRole("button", { name: /create account/i })).toBeInTheDocument();
    expect(screen.queryByText("Sign-up is closed")).not.toBeInTheDocument();
  });

  it("shows a notice and a sign-in link when closed", async () => {
    env.ALLOW_SIGNUP = false;
    render(await SignUpGate());
    expect(screen.getByText("Sign-up is closed")).toBeInTheDocument();
    expect(
      screen.getByText("This Replywise instance is not accepting new accounts."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /sign in/i })).toHaveAttribute("href", "/sign-in");
    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
  });
});

describe("SignInGate", () => {
  it("links to sign-up when open", async () => {
    render(await SignInGate());
    expect(screen.getByRole("link", { name: "Create an account" })).toHaveAttribute(
      "href",
      "/sign-up",
    );
  });

  it("hides the create-account link when closed", async () => {
    env.ALLOW_SIGNUP = false;
    render(await SignInGate());
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Create an account" })).not.toBeInTheDocument();
  });
});
