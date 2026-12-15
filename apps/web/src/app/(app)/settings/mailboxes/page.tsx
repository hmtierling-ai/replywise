import Link from "next/link";
import { Suspense } from "react";
import { MailboxFlash } from "@/components/mailboxes/flash";
import { MailboxList, MailboxListSkeleton } from "@/components/mailboxes/mailbox-list";
import { PageHeader } from "@/components/patterns/page-header";

export const metadata = { title: "Mailboxes" };

export default function MailboxesPage({ searchParams }: PageProps<"/settings/mailboxes">) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
      <PageHeader
        back={
          <Link href="/settings" className="text-label text-muted-foreground hover:text-foreground">
            ← Settings
          </Link>
        }
        title="Mailboxes"
      />
      <p className="mt-1 text-meta text-muted-foreground">
        Connect Gmail or Outlook. Replywise reads your mail and saves reply drafts to your mailbox —
        it never sends email without your confirmation.
      </p>
      <Suspense fallback={null}>
        <MailboxFlash searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<MailboxListSkeleton />}>
        <MailboxList />
      </Suspense>
    </div>
  );
}
