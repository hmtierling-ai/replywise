"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { FieldError } from "@/components/patterns/field-error";
import { FormField } from "@/components/patterns/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel, PanelBody, PanelFooter, PanelHeader } from "@/components/ui/panel";
import { authClient } from "@/lib/auth-client";

export function SignInForm({ allowSignUp }: { allowSignUp: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    const form = new FormData(event.currentTarget);
    const { error: signInError } = await authClient.signIn.email({
      email: String(form.get("email")),
      password: String(form.get("password")),
    });
    setPending(false);
    if (signInError) {
      setError(signInError.message ?? "Unable to sign in. Check your email and password.");
      return;
    }
    router.replace("/inbox");
    router.refresh();
  }

  return (
    <Panel>
      <PanelHeader
        eyebrow="Replywise"
        titleAs="h1"
        title="Welcome back"
        description="Sign in to your Replywise account."
      />
      <form onSubmit={handleSubmit}>
        <PanelBody className="flex flex-col gap-4">
          <FormField id="email" label="Email">
            {(describedBy) => (
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                aria-describedby={describedBy}
              />
            )}
          </FormField>
          <FormField id="password" label="Password">
            {(describedBy) => (
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                aria-describedby={describedBy}
              />
            )}
          </FormField>
          <FieldError>{error}</FieldError>
        </PanelBody>
        <PanelFooter className="mt-6 flex flex-col gap-3">
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Signing in…" : "Sign in"}
          </Button>
          {allowSignUp ? (
            <p className="text-meta text-muted-foreground">
              New to Replywise?{" "}
              <Link href="/sign-up" className="text-foreground underline-offset-4 hover:underline">
                Create an account
              </Link>
            </p>
          ) : null}
        </PanelFooter>
      </form>
    </Panel>
  );
}
