import { Suspense } from "react";
import { SignInGate } from "@/components/auth/auth-gates";
import { RedirectIfSignedIn } from "@/components/auth/redirect-if-signed-in";

export const metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <>
      <Suspense fallback={null}>
        <RedirectIfSignedIn />
      </Suspense>
      <Suspense fallback={null}>
        <SignInGate />
      </Suspense>
    </>
  );
}
