import { Suspense } from "react";
import { AccountMenu } from "@/components/app-shell/account-menu";
import { AppShell } from "@/components/app-shell/app-shell";
import { UserMenuSkeleton } from "@/components/app-shell/user-menu";
import { TrashToastProvider } from "@/components/trash/trash-toast";
import { loadNavCounts } from "@/lib/nav-counts";

// proxy.ts gates these routes on the session cookie; AccountMenu verifies the session itself.
// Pages that read user data must call requireUser() (data access layer) — layouts are not a gate.
export default function AppLayout({ children }: LayoutProps<"/">) {
  // Not awaited: the nav resolves it inside its own Suspense boundary (cacheComponents).
  const counts = loadNavCounts();
  return (
    <AppShell
      counts={counts}
      accountSlot={
        <Suspense fallback={<UserMenuSkeleton />}>
          <AccountMenu />
        </Suspense>
      }
    >
      {/* Holds the "Moved to Trash — Undo" toast across navigation (spec M8 §2.4). */}
      <TrashToastProvider>{children}</TrashToastProvider>
    </AppShell>
  );
}
