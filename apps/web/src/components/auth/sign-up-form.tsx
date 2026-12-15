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

export function SignUpForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    const form = new FormData(event.currentTarget);
    const { error: signUpError } = await authClient.signUp.email({
      name: String(form.get("name")),
      email: String(form.get("email")),
      password: String(form.get("password")),
    });
    setPending(false);
    if (signUpError) {
      setError(signUpError.message ?? "Unable to create your account.");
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
        title="Create your account"
        description="Replywise drafts replies. It never sends email without your confirmation."
      />
      <form onSubmit={handleSubmit}>
        <PanelBody className="flex flex-col gap-4">
          <FormField id="name" label="Name">
            {(describedBy) => (
              <Input
                id="name"
                name="name"
                autoComplete="name"
                required
                aria-describedby={describedBy}
              />
            )}
          </FormField>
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
          <FormField id="password" label="Password" help="At least 12 characters.">
            {(describedBy) => (
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
                aria-describedby={describedBy}
              />
            )}
          </FormField>
          <FieldError>{error}</FieldError>
        </PanelBody>
        <PanelFooter className="mt-6 flex flex-col gap-3">
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Creating account…" : "Create account"}
          </Button>
          <p className="text-meta text-muted-foreground">
            Already have an account?{" "}
            <Link href="/sign-in" className="text-foreground underline-offset-4 hover:underline">
              Sign in
            </Link>
          </p>
        </PanelFooter>
      </form>
    </Panel>
  );
}
