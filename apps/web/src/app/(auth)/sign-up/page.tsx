import { Suspense } from "react";
import { SignUpGate } from "@/components/auth/auth-gates";
import { RedirectIfSignedIn } from "@/components/auth/redirect-if-signed-in";

export const metadata = { title: "Create account" };

export default function SignUpPage() {
  return (
    <>
      <Suspense fallback={null}>
        <RedirectIfSignedIn />
      </Suspense>
      <Suspense fallback={null}>
        <SignUpGate />
      </Suspense>
    </>
  );
}
