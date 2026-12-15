import Link from "next/link";
import { connection } from "next/server";
import { Panel, PanelFooter, PanelHeader } from "@/components/ui/panel";
import { getEnv } from "@/lib/env";
import { SignInForm } from "./sign-in-form";
import { SignUpForm } from "./sign-up-form";

// The env is read per request (after connection()), never at build time. Render inside <Suspense>.

export async function SignInGate() {
  await connection();
  return <SignInForm allowSignUp={getEnv().ALLOW_SIGNUP} />;
}

export async function SignUpGate() {
  await connection();
  if (getEnv().ALLOW_SIGNUP) return <SignUpForm />;
  return (
    <Panel>
      <PanelHeader
        titleAs="h1"
        title="Sign-up is closed"
        description="This Replywise instance is not accepting new accounts."
      />
      <PanelFooter>
        <Link
          href="/sign-in"
          className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
        >
          Sign in
        </Link>
      </PanelFooter>
    </Panel>
  );
}
